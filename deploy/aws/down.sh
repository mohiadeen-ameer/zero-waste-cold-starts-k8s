#!/bin/bash
# Copies the results, deletes everything up.sh created, and checks that nothing is left.
#   AWS_PROFILE=bench bash deploy/aws/down.sh results/aws
set -uo pipefail
cd "$(dirname "$0")/../.."
export AWS_PAGER="" AWS_REGION=us-east-1
export KUBECONFIG=${BENCH_KUBECONFIG:-$HOME/.kube/coldstart-bench}
OUT=${1:-}
if [ -n "$OUT" ]; then
  mkdir -p "$OUT" && kubectl cp bench-driver:/data "$OUT" && kubectl logs bench-driver > "$OUT/driver.log" && ls -l "$OUT" \
    || { echo "Could not copy the results, so nothing was deleted. Run without a folder to delete anyway."; exit 1; }
fi
aws cloudformation delete-stack --stack-name coldstart-bench
aws cloudformation wait stack-delete-complete --stack-name coldstart-bench && echo "cluster stack deleted"
aws cloudformation delete-stack --stack-name coldstart-bench-support
aws cloudformation wait stack-delete-complete --stack-name coldstart-bench-support && echo "support stack deleted"
aws logs delete-log-group --log-group-name /aws/eks/coldstart-bench/cluster 2>/dev/null
echo "left over (every line should be empty):"
echo "  clusters:  $(aws eks list-clusters --query 'clusters[]' --output text)"
echo "  servers:   $(aws ec2 describe-instances --filters Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[].Instances[].InstanceId' --output text)"
echo "  disks:     $(aws ec2 describe-volumes --query 'Volumes[].VolumeId' --output text)"
echo "  addresses: $(aws ec2 describe-addresses --query 'Addresses[].PublicIp' --output text)"
echo "  gateways:  $(aws ec2 describe-nat-gateways --filter Name=state,Values=available,pending --query 'NatGateways[].NatGatewayId' --output text)"
echo "  images:    $(aws ecr describe-repositories --query 'repositories[].repositoryName' --output text)"
echo "  stacks:    $(aws cloudformation list-stacks --query "StackSummaries[?StackStatus!='DELETE_COMPLETE'].StackName" --output text)"
