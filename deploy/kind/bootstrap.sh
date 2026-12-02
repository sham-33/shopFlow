#!/usr/bin/env bash
# Creates the local kind cluster and installs Argo CD, which then deploys
# everything else from Git (docs/plan.md, sections 10.4 and 10.6):
#
#   npm run images:build   optional: images tagged `local`, loaded into the cluster
#   npm run cluster:up     this script
#
# Every kubectl and helm call names the kind context, so no other cluster in
# your kubeconfig is ever touched.
set -euo pipefail

CLUSTER=shopflow
CONTEXT="kind-${CLUSTER}"
ARGOCD_CHART_VERSION=10.18.1
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SERVICES=(order-service inventory-service payment-service)

if ! kind get clusters | grep -qx "${CLUSTER}"; then
  kind create cluster --config "${ROOT}/deploy/kind/cluster.yaml"
fi

# Until CI has pushed images, the services run the ones built on this machine.
for service in "${SERVICES[@]}"; do
  image="ghcr.io/sham-33/shopflow-${service}:local"
  if docker image inspect "${image}" >/dev/null 2>&1; then
    kind load docker-image "${image}" --name "${CLUSTER}"
  fi
done

helm repo add argo https://argoproj.github.io/argo-helm --force-update >/dev/null
helm upgrade --install argocd argo/argo-cd \
  --kube-context "${CONTEXT}" \
  --namespace argocd --create-namespace \
  --version "${ARGOCD_CHART_VERSION}" \
  --values "${ROOT}/deploy/argocd/values.yaml" \
  --wait

kubectl --context "${CONTEXT}" apply -f "${ROOT}/deploy/argocd/root.yaml"

cat <<INFO

Argo CD now deploys deploy/argocd/apps from the main branch on GitHub.
  UI:       kubectl --context ${CONTEXT} -n argocd port-forward svc/argocd-server 8443:80
            then http://localhost:8443 as admin, with the password from:
            kubectl --context ${CONTEXT} -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d
  Progress: kubectl --context ${CONTEXT} -n argocd get applications
INFO
