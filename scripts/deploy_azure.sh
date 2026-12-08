#!/usr/bin/env bash
set -euo pipefail

RG="${1:-${AZURE_RESOURCE_GROUP:-rg-finops-rpa-ea}}"
LOC="${2:-${AZURE_LOCATION:-eastasia}}"
PG_PASS="${AZURE_PG_PASSWORD:-$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 18)Aa1!}"
WORKER_KEY="${AZURE_WORKER_API_KEY:-$(openssl rand -hex 24)}"

echo "==> Ensuring Azure resource providers are registered..."
for ns in Microsoft.OperationalInsights Microsoft.Insights Microsoft.ContainerRegistry Microsoft.KeyVault Microsoft.DBforPostgreSQL Microsoft.App; do
  az provider register --namespace "${ns}" --wait >/dev/null
done

echo "==> Validating Bicep template..."
az bicep build --file infra/azure/main.bicep --stdout >/dev/null

echo "==> Creating Resource Group ${RG} in ${LOC}..."
az group create --name "${RG}" --location "${LOC}" --output none

echo "==> Deploying FinOps RPA Orchestrator base infrastructure to Azure..."
az deployment group create \
  --resource-group "${RG}" \
  --name finops-rpa-deploy \
  --template-file infra/azure/main.bicep \
  --parameters @infra/azure/parameters.json postgresAdminPassword="${PG_PASS}" workerApiKey="${WORKER_KEY}" deployContainerApps=false useAcrImages=false \
  --output table

ACR_SERVER=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.acrLoginServer.value -o tsv)
ACR_NAME="${ACR_SERVER%%.*}"
PG_SERVER=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.postgresServerName.value -o tsv)
PG_FQDN=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.postgresFqdn.value -o tsv)
WORKER_APP=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.workerAppName.value -o tsv)
JAVA_APP=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.javaAppName.value -o tsv)
UI_APP=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.uiAppName.value -o tsv)
JAVA_URL=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.javaApiUrl.value -o tsv)
UI_URL=$(az deployment group show -g "${RG}" -n finops-rpa-deploy --query properties.outputs.workbenchUiUrl.value -o tsv)

echo "==> Initializing Azure PostgreSQL 16 schema and institutional seed data..."
MY_IP=$(curl -sf https://api.ipify.org)
cleanup_fw() {
  az postgres flexible-server firewall-rule delete -g "${RG}" --server-name "${PG_SERVER}" --name TempDeployClientIP --yes >/dev/null 2>&1 || true
}
trap cleanup_fw EXIT

az postgres flexible-server firewall-rule create \
  -g "${RG}" \
  --server-name "${PG_SERVER}" \
  --name TempDeployClientIP \
  --start-ip-address "${MY_IP}" \
  --end-ip-address "${MY_IP}" \
  --output none

PGPASSWORD="${PG_PASS}" psql "host=${PG_FQDN} port=5432 dbname=finops_rpa user=finopsadmin sslmode=require" -f db/schema.sql
PGPASSWORD="${PG_PASS}" psql "host=${PG_FQDN} port=5432 dbname=finops_rpa user=finopsadmin sslmode=require" -f db/seed.sql
cleanup_fw
trap - EXIT

echo "==> Building linux/amd64 container images & pushing to ${ACR_SERVER}..."
IMAGE_TAG="v$(date +%Y%m%d%H%M%S)"
ACR_TOKEN=$(az acr login --name "${ACR_NAME}" --expose-token --output tsv --query accessToken)
echo "${ACR_TOKEN}" | docker login "${ACR_SERVER}" --username 00000000-0000-0000-0000-000000000000 --password-stdin

docker build --platform linux/amd64 -t "${ACR_SERVER}/finops-rpa-worker:${IMAGE_TAG}" -f rpa-worker/Dockerfile .
docker push "${ACR_SERVER}/finops-rpa-worker:${IMAGE_TAG}"

docker build --platform linux/amd64 -t "${ACR_SERVER}/finops-java-api:${IMAGE_TAG}" ./backend-java
docker push "${ACR_SERVER}/finops-java-api:${IMAGE_TAG}"

docker build --platform linux/amd64 -t "${ACR_SERVER}/finops-workbench-ui:${IMAGE_TAG}" --build-arg "VITE_API_BASE_URL=${JAVA_URL}" ./frontend
docker push "${ACR_SERVER}/finops-workbench-ui:${IMAGE_TAG}"

echo "==> Activating ACR Container App revisions declaratively via Bicep (${IMAGE_TAG})..."
az deployment group create \
  --resource-group "${RG}" \
  --name finops-rpa-deploy \
  --template-file infra/azure/main.bicep \
  --parameters @infra/azure/parameters.json postgresAdminPassword="${PG_PASS}" workerApiKey="${WORKER_KEY}" deployContainerApps=true useAcrImages=true imageTag="${IMAGE_TAG}" \
  --output table

echo "==> Deployment complete!"
echo "    Java API URL:     ${JAVA_URL}"
echo "    Workbench UI URL: ${UI_URL}"
