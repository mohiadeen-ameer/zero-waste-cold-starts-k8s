apiVersion: admissionregistration.k8s.io/v1
kind: MutatingWebhookConfiguration
metadata:
  name: startup-cpu-boost-webhook
webhooks:
  - name: startupcpuboost.scaling.example.com
    admissionReviewVersions: ["v1"]
    sideEffects: None
    timeoutSeconds: 10
    reinvocationPolicy: Never
    failurePolicy: Ignore  # use "Fail" only for guaranteed boosts with an HA (multi-replica) controller
    clientConfig:
      service:
        namespace: startup-cpu-boost-system
        name: startup-cpu-boost-webhook
        path: /mutate
        port: 443
      caBundle: ${CA_BUNDLE}
    rules:
      - operations: ["CREATE"]
        apiGroups: [""]
        apiVersions: ["v1"]
        resources: ["pods"]
        scope: "*"
    # Opt-in per namespace: label a namespace `startup-cpu-boost: enabled` to enable boosting there.
    # This automatically keeps openshift-*, kube-*, and the controller's own namespace out of scope.
    namespaceSelector:
      matchLabels:
        startup-cpu-boost: enabled
