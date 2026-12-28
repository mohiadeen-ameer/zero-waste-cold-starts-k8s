FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server.js boost.js ./
# Ensure files are world-readable for the non-root user (COPY preserves host perms).
RUN chmod -R a+r /app
# Trust the in-cluster API server CA so global fetch() can talk to kube-apiserver.
ENV NODE_EXTRA_CA_CERTS=/var/run/secrets/kubernetes.io/serviceaccount/ca.crt
# Run as non-root (Kubernetes restricted Pod Security Standard).
USER node
EXPOSE 8443 8080
CMD ["node", "server.js"]
