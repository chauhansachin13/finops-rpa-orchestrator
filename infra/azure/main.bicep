targetScope = 'resourceGroup'

@description('Deployment region for FinOps RPA Orchestrator')
param location string = resourceGroup().location

@description('Environment suffix')
param environmentName string = 'prod'

@description('Unique lowercase prefix for globally unique Azure names')
@minLength(4)
@maxLength(12)
param namePrefix string = 'finopsrpa'

@description('Deploy Container Apps once ACR images are pushed')
param deployContainerApps bool = true

@description('Deploy custom images from ACR once built; keep false for initial bootstrap')
param useAcrImages bool = false

@description('Immutable container image tag deployed to Azure Container Apps')
param imageTag string = 'latest'

@secure()
@description('PostgreSQL administrator password')
param postgresAdminPassword string

@secure()
@description('Shared X-Worker-Api-Key protecting internal/external worker endpoints')
param workerApiKey string = ''

@description('PostgreSQL administrator username')
param postgresAdminUser string = 'finopsadmin'

var uniqueSuffix = uniqueString(resourceGroup().id, environmentName)
var acrName = toLower('${namePrefix}acr${take(uniqueSuffix, 6)}')
var kvName = toLower('${namePrefix}-kv-${take(uniqueSuffix, 6)}')
var pgServerName = toLower('${namePrefix}-pg-${take(uniqueSuffix, 6)}')
var lawName = '${namePrefix}-logs-${environmentName}'
var appInsightsName = '${namePrefix}-appi-${environmentName}'
var caeName = '${namePrefix}-cae-${environmentName}'

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: lawName
  location: location
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: appInsightsName
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logAnalytics.id
  }
}

resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: acrName
  location: location
  sku: {
    name: 'Basic'
  }
  properties: {
    adminUserEnabled: false
  }
}

resource managedIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${namePrefix}-identity-${environmentName}'
  location: location
}

var acrPullRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')

resource acrPullAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, managedIdentity.id, acrPullRoleId)
  scope: acr
  properties: {
    roleDefinitionId: acrPullRoleId
    principalId: managedIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: kvName
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: pgServerName
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '16'
    administratorLogin: postgresAdminUser
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: 32
    }
    backup: {
      backupRetentionDays: 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
  }
}

resource postgresDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: 'finops_rpa'
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

resource postgresAzureServicesRule 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: postgres
  name: 'AllowAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource containerAppsEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: caeName
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
  }
}

resource rpaWorkerApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: '${namePrefix}-worker-${environmentName}'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${managedIdentity.id}': {}
    }
  }
  dependsOn: [
    acrPullAssignment
  ]
  properties: {
    managedEnvironmentId: containerAppsEnv.id
    configuration: {
      ingress: {
        external: true
        targetPort: 8103
        transport: 'http'
        traffic: [
          {
            latestRevision: true
            weight: 100
          }
        ]
      }
      secrets: [
        {
          name: 'pg-password'
          value: postgresAdminPassword
        }
        {
          name: 'worker-api-key'
          value: workerApiKey
        }
      ]
      registries: [
        {
          server: acr.properties.loginServer
          identity: managedIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'rpa-worker'
          image: useAcrImages ? '${acr.properties.loginServer}/finops-rpa-worker:${imageTag}' : 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          env: [
            { name: 'FINOPS_DB_HOST', value: postgres.properties.fullyQualifiedDomainName }
            { name: 'FINOPS_DB_PORT', value: '5432' }
            { name: 'FINOPS_DB_NAME', value: 'finops_rpa' }
            { name: 'FINOPS_DB_USER', value: postgresAdminUser }
            { name: 'FINOPS_DB_PASSWORD', secretRef: 'pg-password' }
            { name: 'FINOPS_DB_SSLMODE', value: 'require' }
            { name: 'FINOPS_WORKER_API_KEY', secretRef: 'worker-api-key' }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 3
      }
    }
  }
}

resource javaMiddleTierApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: '${namePrefix}-java-${environmentName}'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${managedIdentity.id}': {}
    }
  }
  dependsOn: [
    acrPullAssignment
  ]
  properties: {
    managedEnvironmentId: containerAppsEnv.id
    configuration: {
      ingress: {
        external: true
        targetPort: 8083
        transport: 'auto'
        traffic: [
          {
            latestRevision: true
            weight: 100
          }
        ]
      }
      secrets: [
        {
          name: 'pg-password'
          value: postgresAdminPassword
        }
        {
          name: 'worker-api-key'
          value: workerApiKey
        }
      ]
      registries: [
        {
          server: acr.properties.loginServer
          identity: managedIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'java-api'
          image: useAcrImages ? '${acr.properties.loginServer}/finops-java-api:${imageTag}' : 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: [
            { name: 'SERVER_PORT', value: '8083' }
            { name: 'FINOPS_DB_URL', value: 'jdbc:postgresql://${postgres.properties.fullyQualifiedDomainName}:5432/finops_rpa?sslmode=require' }
            { name: 'FINOPS_DB_USER', value: postgresAdminUser }
            { name: 'FINOPS_DB_PASSWORD', secretRef: 'pg-password' }
            { name: 'FINOPS_RPA_WORKER_URL', value: 'https://${namePrefix}-worker-${environmentName}.${containerAppsEnv.properties.defaultDomain}' }
            { name: 'FINOPS_WORKER_API_KEY', secretRef: 'worker-api-key' }
            { name: 'FINOPS_CORS_ORIGINS', value: 'https://*.azurecontainerapps.io,http://localhost:5183,http://127.0.0.1:5183' }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: appInsights.properties.ConnectionString }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 4
      }
    }
  }
}

resource frontendApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: '${namePrefix}-ui-${environmentName}'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${managedIdentity.id}': {}
    }
  }
  dependsOn: [
    acrPullAssignment
  ]
  properties: {
    managedEnvironmentId: containerAppsEnv.id
    configuration: {
      ingress: {
        external: true
        targetPort: 80
        transport: 'auto'
        traffic: [
          {
            latestRevision: true
            weight: 100
          }
        ]
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: managedIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'workbench-ui'
          image: useAcrImages ? '${acr.properties.loginServer}/finops-workbench-ui:${imageTag}' : 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 2
      }
    }
  }
}

output acrLoginServer string = acr.properties.loginServer
output postgresServerName string = postgres.name
output postgresFqdn string = postgres.properties.fullyQualifiedDomainName
output workerAppName string = '${namePrefix}-worker-${environmentName}'
output javaAppName string = '${namePrefix}-java-${environmentName}'
output uiAppName string = '${namePrefix}-ui-${environmentName}'
output javaApiUrl string = 'https://${namePrefix}-java-${environmentName}.${containerAppsEnv.properties.defaultDomain}'
output workbenchUiUrl string = 'https://${namePrefix}-ui-${environmentName}.${containerAppsEnv.properties.defaultDomain}'
output keyVaultUri string = keyVault.properties.vaultUri
