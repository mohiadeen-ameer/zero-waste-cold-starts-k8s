CLUSTER ?= coldstarts
NS ?= startup-cpu-boost-system
DEMO_NS ?= demo

.PHONY: cluster images load deploy demo bench observe clean

## Create the local kind cluster with InPlacePodVerticalScaling enabled
cluster:
	kind create cluster --name $(CLUSTER) --config kind-config.yaml

## Build the controller and Spring Boot demo images
images:
	docker build -t startup-cpu-boost:local controller
	docker build -t springboot-demo:v1 springboot-demo
	docker build -t spacy-ai:v1 ai-demo

## Load the images into the kind cluster
load:
	kind load docker-image startup-cpu-boost:local --name $(CLUSTER)
	kind load docker-image springboot-demo:v1 --name $(CLUSTER)
	kind load docker-image spacy-ai:v1 --name $(CLUSTER)

## Deploy CRD, RBAC, controller, TLS cert, and webhook
deploy:
	kubectl create namespace $(NS) --dry-run=client -o yaml | kubectl apply -f -
	kubectl apply -f deploy/crd.yaml
	kubectl apply -f deploy/rbac.yaml
	kubectl apply -f deploy/controller.yaml
	bash deploy/cert-gen.sh
	kubectl -n $(NS) rollout restart deploy/startup-cpu-boost
	kubectl -n $(NS) rollout status deploy/startup-cpu-boost --timeout=120s
	kubectl apply -f deploy/webhook.yaml

## Deploy the boost policy and the Spring Boot demo workloads (scaled to 0)
demo:
	kubectl create namespace $(DEMO_NS) --dry-run=client -o yaml | kubectl apply -f -
	kubectl label namespace $(DEMO_NS) startup-cpu-boost=enabled --overwrite
	kubectl apply -f deploy/demo/boost-policy.yaml
	kubectl apply -f deploy/demo/springboot-boosted.yaml
	kubectl apply -f deploy/demo/springboot-control.yaml
	kubectl apply -f deploy/demo/springboot-boosted-apc1.yaml
	kubectl apply -f deploy/demo/springboot-burstable.yaml
	kubectl apply -f deploy/demo/spacy-ai-boosted.yaml
	kubectl apply -f deploy/demo/spacy-ai-control.yaml
	kubectl -n $(DEMO_NS) scale deployment/springboot-boosted --replicas=0
	kubectl -n $(DEMO_NS) scale deployment/springboot-control --replicas=0
	kubectl -n $(DEMO_NS) scale deployment/springboot-boosted-apc1 --replicas=0
	kubectl -n $(DEMO_NS) scale deployment/springboot-burstable --replicas=0
	kubectl -n $(DEMO_NS) scale deployment/spacy-ai-boosted --replicas=0
	kubectl -n $(DEMO_NS) scale deployment/spacy-ai-control --replicas=0

## Benchmark (3 runs each, one at a time)
bench:
	python3 tools/benchmark.py springboot-boosted 3
	python3 tools/benchmark.py springboot-control 3
	python3 tools/benchmark.py springboot-burstable 3
	python3 tools/benchmark.py springboot-boosted-apc1 3
	python3 tools/benchmark.py spacy-ai-boosted 3
	python3 tools/benchmark.py spacy-ai-control 3

## Watch controller logs
observe:
	kubectl -n $(NS) logs -f deploy/startup-cpu-boost

clean:
	kind delete cluster --name $(CLUSTER)
