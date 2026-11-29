#!/usr/bin/env bash
# Generates a self-signed CA + serving cert for the mutating webhook, installs
# the cert as a TLS Secret, and renders deploy/webhook.yaml with the CA bundle.
set -euo pipefail

NS="${NS:-startup-cpu-boost-system}"
SERVICE="startup-cpu-boost-webhook"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CERTDIR="$DIR/certs"
mkdir -p "$CERTDIR"
cd "$CERTDIR"

echo ">> generating CA + serving cert for ${SERVICE}.${NS}.svc"
openssl genrsa -out ca.key 2048 2>/dev/null
openssl req -x509 -new -nodes -key ca.key -subj "/CN=startup-cpu-boost-ca" -days 3650 -out ca.crt 2>/dev/null

openssl genrsa -out server.key 2048 2>/dev/null
cat > server.conf <<EOF
[req]
distinguished_name = dn
req_extensions = v3_req
prompt = no
[dn]
CN = ${SERVICE}.${NS}.svc
[v3_req]
subjectAltName = @alt_names
[alt_names]
DNS.1 = ${SERVICE}
DNS.2 = ${SERVICE}.${NS}
DNS.3 = ${SERVICE}.${NS}.svc
DNS.4 = ${SERVICE}.${NS}.svc.cluster.local
EOF
openssl req -new -key server.key -config server.conf -out server.csr 2>/dev/null
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 3650 -extensions v3_req -extfile server.conf -out server.crt 2>/dev/null

echo ">> upserting TLS Secret ${SERVICE}-certs in namespace ${NS}"
kubectl -n "$NS" create secret tls startup-cpu-boost-webhook-certs \
  --cert=server.crt --key=server.key \
  --dry-run=client -o yaml | kubectl apply -f -

CA_BUNDLE="$(base64 < ca.crt | tr -d '\n')"
sed "s|\${CA_BUNDLE}|${CA_BUNDLE}|g" "$DIR/webhook.yaml.tpl" > "$DIR/webhook.yaml"
echo ">> wrote deploy/webhook.yaml (caBundle length ${#CA_BUNDLE})"
