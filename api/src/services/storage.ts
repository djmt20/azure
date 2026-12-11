import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';

export interface BlobClientProvider {
  getClient(): BlobServiceClient;
}

export interface IStorageService {
  upload(container: string, name: string, data: Buffer, contentType?: string): Promise<string>;
  download(container: string, name: string): Promise<Buffer>;
  list(container: string): Promise<string[]>;
  delete(container: string, name: string): Promise<void>;
  healthCheck(): Promise<boolean>;
}

export class AzuriteBlobClientProvider implements BlobClientProvider {
  private readonly connectionString =
    process.env.STORAGE_CONNECTION_STRING ?? 'UseDevelopmentStorage=true';

  getClient(): BlobServiceClient {
    return BlobServiceClient.fromConnectionString(this.connectionString);
  }
}

export class ManagedIdentityBlobClientProvider implements BlobClientProvider {
  private readonly account = process.env.AZURE_STORAGE_ACCOUNT;

  constructor() {
    if (!this.account) throw new Error('AZURE_STORAGE_ACCOUNT is required outside Development');
  }

  getClient(): BlobServiceClient {
    return new BlobServiceClient(
      `https://${this.account}.blob.core.windows.net`,
      new DefaultAzureCredential(),
    );
  }
}

export function createBlobClientProvider(): BlobClientProvider {
  return process.env.AZURE_FUNCTIONS_ENVIRONMENT === 'Development'
    ? new AzuriteBlobClientProvider()
    : new ManagedIdentityBlobClientProvider();
}

export class BlobStorageService implements IStorageService {
  constructor(private readonly provider: BlobClientProvider) {}

  async upload(container: string, name: string, data: Buffer, contentType = 'application/octet-stream') {
    const client = this.provider.getClient().getContainerClient(container);
    await client.createIfNotExists();
    const blob = client.getBlockBlobClient(name);
    await blob.uploadData(data, { blobHTTPHeaders: { blobContentType: contentType } });
    return blob.url;
  }

  async download(container: string, name: string): Promise<Buffer> {
    const response = await this.provider.getClient().getContainerClient(container)
      .getBlobClient(name).downloadToBuffer();
    return response;
  }

  async list(container: string): Promise<string[]> {
    const client = this.provider.getClient().getContainerClient(container);
    const names: string[] = [];
    for await (const item of client.listBlobsFlat()) names.push(item.name);
    return names;
  }

  async delete(container: string, name: string): Promise<void> {
    await this.provider.getClient().getContainerClient(container)
      .getBlobClient(name).deleteIfExists();
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.provider.getClient().getContainerClient('products').getProperties();
      return true;
    } catch {
      return false;
    }
  }
}
