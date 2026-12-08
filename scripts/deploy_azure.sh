#!/usr/bin/env bash
set -euo pipefail

RG="${AZURE_RESOURCE_GROUP:-rg-finops-rpa-prod}"
LOC="${AZURE_LOCATION:-centralindia}"
PG_PASS="${AZURE_PG_PASSWORD:?Set AZURE_PG_PASSWORD before running deploy_azure.sh}"

echo "==> Validating Bicep template..."
az bicep build --file infra/azure/main.bicep

echo "==> Creating Resource Group ${RG} in ${LOC}..."
az group create --name "${RG}" --location "${LOC}" --output none

echo "==> Deploying FinOps RPA Orchestrator infrastructure to Azure..."
az deployment group create \
  --resource-group "${RG}" \
  --template-file infra/azure/main.bicep \
  --parameters @infra/azure/parameters.json postgresAdminPassword="${PG_PASS}" \
  --output table

ACR_SERVER=$(az deployment group show -g "${RG}" -n main --query properties.outputs.acrLoginServer.value -o tsv)
ACR_NAME="${ACR_SERVER%%.*}"

echo "==> Building & pushing container images to ${ACR_SERVER}..."
az acr build --registry "${ACR_NAME}" --image finops-rpa-worker:latest ./rpa-worker
az acr build --registry "${ACR_NAME}" --image finops-java-api:latest ./backend-java
az acr build --registry "${ACR_NAME}" --image finops-workbench-ui:latest ./frontend

echo "==> Updating Azure Container Apps with built images..."
az containerapp update -g "${RG}" -n finopsrpa-worker-prod --image "${ACR_SERVER}/finops-rpa-worker:latest" --output none
az containerapp update -g "${RG}" -n finopsrpa-java-prod --image "${ACR_SERVER}/finops-java-api:latest" --output none

echo "==> Deployment complete! Java API URL:"
az deployment group show -g "${RG}" -n main --query properties.outputs.javaApiUrl.value -o tsv
