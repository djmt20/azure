param location string
param resourcePrefix string
param tags object
param postgresHost string
param postgresDb string
param storageAccountName string
param allowedOrigin string
param deployerObjectId string
@secure()
param authJwtSecret string
@secure()
param appSecretKey string
@secure()
param stripeSecretKey string
@secure()
param stripeWebhookSecret string
param publicAppUrl string

var flexPlanName = 'asp-${resourcePrefix}'
var functionAppName = 'func-${resourcePrefix}'
var deploymentStorageName = 'stfunc${uniqueString(resourceGroup().id)}'
var deploymentContainerName = 'app-package'
var appInsightsName = 'ai-${resourcePrefix}'
var storageBlobDataContributorRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')

resource deploymentStorage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: deploymentStorageName
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  tags: tags
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    supportsHttpsTrafficOnly: true
    minimumTlsVersion: 'TLS1_2'
  }
}

resource deploymentBlobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: deploymentStorage
  name: 'default'
}

resource deploymentContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: deploymentBlobService
  name: deploymentContainerName
  properties: {
    publicAccess: 'None'
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: appInsightsName
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    RetentionInDays: 30
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
  }
}

resource flexPlan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: flexPlanName
  location: location
  tags: tags
  kind: 'functionapp'
  sku: {
    tier: 'FlexConsumption'
    name: 'FC1'
  }
  properties: {
    reserved: true
  }
}

resource functionApp 'Microsoft.Web/sites@2023-12-01' = {
  name: functionAppName
  location: location
  tags: tags
  kind: 'functionapp,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: flexPlan.id
    httpsOnly: true
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      cors: {
        allowedOrigins: [
          allowedOrigin
        ]
        supportCredentials: false
      }
      appSettings: [
        {
          name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
          value: appInsights.properties.ConnectionString
        }
        {
          name: 'AzureWebJobsStorage__accountName'
          value: deploymentStorage.name
        }
        {
          name: 'AzureWebJobsStorage__credential'
          value: 'managedidentity'
        }
        {
          name: 'PGHOST'
          value: postgresHost
        }
        {
          name: 'PGDATABASE'
          value: postgresDb
        }
        {
          name: 'PGUSER'
          value: functionAppName
        }
        {
          name: 'PGSSLMODE'
          value: 'require'
        }
        {
          name: 'AZURE_STORAGE_ACCOUNT'
          value: storageAccountName
        }
        {
          name: 'AUTH_ISSUER'
          value: 'https://${functionAppName}.azurewebsites.net/'
        }
        {
          name: 'AUTH_AUDIENCE'
          value: 'marketplace-api'
        }
        {
          name: 'AUTH_JWT_SECRET'
          value: authJwtSecret
        }
        {
          name: 'APP_SECRET_KEY'
          value: appSecretKey
        }
        {
          name: 'STRIPE_SECRET_KEY'
          value: stripeSecretKey
        }
        {
          name: 'STRIPE_WEBHOOK_SECRET'
          value: stripeWebhookSecret
        }
        {
          name: 'STRIPE_PLATFORM_FEE_RATE'
          value: '0.10'
        }
        {
          name: 'PUBLIC_APP_URL'
          value: publicAppUrl
        }
      ]
    }
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${deploymentStorage.properties.primaryEndpoints.blob}${deploymentContainerName}'
          authentication: {
            type: 'SystemAssignedIdentity'
          }
        }
      }
      scaleAndConcurrency: {
        instanceMemoryMB: 2048
        maximumInstanceCount: 100
      }
      runtime: {
        name: 'node'
        version: '22'
      }
    }
  }
}

resource functionStorageRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(deploymentStorage.id, functionApp.id, storageBlobDataContributorRoleId)
  scope: deploymentStorage
  properties: {
    roleDefinitionId: storageBlobDataContributorRoleId
    principalId: functionApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

resource deployerStorageRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(deploymentStorage.id, deployerObjectId, storageBlobDataContributorRoleId)
  scope: deploymentStorage
  properties: {
    roleDefinitionId: storageBlobDataContributorRoleId
    principalId: deployerObjectId
    principalType: 'User'
  }
}

resource functionAppDiagnostics 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'appInsights'
  scope: functionApp
  properties: {
    workspaceId: '/subscriptions/${subscription().subscriptionId}/resourcegroups/rg-marketplace-prod-5486/providers/microsoft.operationalinsights/workspaces/law-marketplace-prod-5486'
    logs: [
      {
        category: 'FunctionAppLogs'
        enabled: true
      }
    ]
  }
}

output name string = functionApp.name
output id string = functionApp.id
output endpoint string = 'https://${functionApp.properties.defaultHostName}'
output principalId string = functionApp.identity.principalId
