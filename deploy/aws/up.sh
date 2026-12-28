#!/bin/bash
# Creates the benchmark cluster on AWS and starts the tests. THIS COSTS MONEY (about $0.50 an hour).
#   AWS_PROFILE=bench bash deploy/aws/up.sh
# Options (environment): ONDEMAND=1 SPOT=2 HOURS=6 ARGS="startup latency scaleout"
# A timer inside AWS deletes the cluster after HOURS hours, whatever happens to this machine.
set -euo pipefail
cd "$(dirname "$0")/../.."
export AWS_PAGER="" AWS_REGION=us-east-1
ONDEMAND=${ONDEMAND:-1} SPOT=${SPOT:-2} HOURS=${HOURS:-6} ARGS=${ARGS:-"startup latency scaleout"}
export KUBECONFIG=${BENCH_KUBECONFIG:-$HOME/.kube/coldstart-bench}
say() { echo "[$(date +%H:%M:%S)] $*"; }

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
quota() { aws service-quotas get-service-quota --service-code ec2 --quota-code "$1" --query Quota.Value --output text | cut -d. -f1; }
[ "$(quota L-1216C47A)" -ge $((ONDEMAND * 4 + 2)) ] || { echo "On-demand vCPU quota is too low"; exit 1; }
[ "$(quota L-34B43A08)" -ge $((SPOT * 4)) ] || { echo "Spot vCPU quota is too low"; exit 1; }
DELETE_AT=$(python3 -c "import datetime as d;print((d.datetime.now(d.timezone.utc)+d.timedelta(hours=$HOURS)).strftime('%Y-%m-%dT%H:%M:%S'))")
MYIP=$(curl -fsS https://checkip.amazonaws.com)/32

say "support stack: image repositories and the delete timer ($DELETE_AT UTC)"
aws cloudformation deploy --stack-name coldstart-bench-support --template-file deploy/aws/support.yaml \
  --capabilities CAPABILITY_IAM --parameter-overrides ClusterStack=coldstart-bench DeleteAt="$DELETE_AT" --no-fail-on-empty-changeset
if [ "$SPOT" -gt 0 ]; then aws iam create-service-linked-role --aws-service-name spot.amazonaws.com >/dev/null 2>&1 || true; fi

say "cluster stack: started (usually 12 to 20 minutes)"
aws cloudformation create-stack --stack-name coldstart-bench --template-body file://deploy/aws/cluster.yaml \
  --capabilities CAPABILITY_IAM --on-failure DELETE \
  --parameters ParameterKey=OnDemandNodes,ParameterValue="$ONDEMAND" ParameterKey=SpotNodes,ParameterValue="$SPOT" \
  ParameterKey=MyIp,ParameterValue="$MYIP" >/dev/null

say "pushing images"
REPO=$ACCOUNT.dkr.ecr.$AWS_REGION.amazonaws.com/
aws ecr get-login-password | docker login -u AWS --password-stdin "$REPO" >/dev/null 2>&1
docker build -q -t startup-cpu-boost:local controller
docker build -q -t bench-driver:v1 -f deploy/aws/driver/Dockerfile .
docker tag startup-cpu-boost:local "${REPO}startup-cpu-boost:v2"
for i in springboot-demo:v1 spacy-ai:v1 bench-driver:v1; do docker tag $i "$REPO$i"; done
for i in startup-cpu-boost:v2 springboot-demo:v1 spacy-ai:v1 bench-driver:v1; do docker push -q "$REPO$i"; done

say "waiting for the cluster"
aws cloudformation wait stack-create-complete --stack-name coldstart-bench
aws eks update-kubeconfig --name coldstart-bench --kubeconfig "$KUBECONFIG" >/dev/null
kubectl wait --for=condition=Ready nodes --all --timeout=300s

say "installing the controller"
T=$(mktemp -d); cp -R deploy "$T/"
kubectl create namespace startup-cpu-boost-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f deploy/crd.yaml -f deploy/rbac.yaml
bash "$T/deploy/cert-gen.sh"
sed "s|image: startup-cpu-boost:local|image: ${REPO}startup-cpu-boost:v2|" deploy/controller.yaml | kubectl apply -f -
kubectl -n startup-cpu-boost-system rollout status deploy/startup-cpu-boost --timeout=180s
kubectl apply -f "$T/deploy/webhook.yaml"
rm -rf "$T"

say "starting the tests"
IMAGE_REPO=$REPO ARGS=$ARGS python3 -c "
import os, re
print(re.sub(r'\\$\{(\w+)\}', lambda m: os.environ[m[1]], open('deploy/aws/driver.yaml').read()))" | kubectl apply -f -
say "running. Follow with: KUBECONFIG=$KUBECONFIG kubectl logs -f bench-driver"
