param location string
param resourcePrefix string
param tags object

var swaName = 'swa-${resourcePrefix}'

resource staticWebApp 'Microsoft.Web/staticSites@2023-12-01' = {
  name: swaName
  location: location
  tags: tags
  sku: {
    name: 'Standard'
    tier: 'Standard'
  }
  properties: {
    provider: 'None'
  }
  identity: {
    type: 'SystemAssigned'
  }
}

output name string = staticWebApp.name
output id string = staticWebApp.id
output endpoint string = staticWebApp.properties.defaultHostname
