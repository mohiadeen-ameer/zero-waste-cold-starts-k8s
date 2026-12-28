# Build from the repository root: docker build -f deploy/aws/driver/Dockerfile -t bench-driver:v1 .
FROM registry.k8s.io/kubectl:v1.36.0 AS kubectl
FROM python:3.12-slim
COPY --from=kubectl /bin/kubectl /usr/local/bin/kubectl
COPY tools/full_benchmark.py tools/cluster_benchmark.py /bench/
USER 1000
ENTRYPOINT ["python", "-u", "/bench/cluster_benchmark.py"]
