#!/usr/bin/env bash
set -euo pipefail

RG="${1:-${AZURE_RESOURCE_GROUP:-rg-finops-rpa-ea}}"
echo "Deleting Azure resource group ${RG} (prevents ongoing billing)..."
az group delete --name "${RG}" --yes --no-wait
