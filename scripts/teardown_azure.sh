#!/usr/bin/env bash
set -euo pipefail

RG="${AZURE_RESOURCE_GROUP:-rg-finops-rpa-prod}"
echo "Deleting Azure resource group ${RG} (prevents ongoing billing)..."
az group delete --name "${RG}" --yes --no-wait
