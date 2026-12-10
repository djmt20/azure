import type { IDatabaseService } from './database.js';
import { createPostgresDatabase } from './database.js';
import type { IStorageService } from './storage.js';
import { BlobStorageService, createBlobClientProvider } from './storage.js';
import type { IAuthService } from './auth.js';
import { JwtAuthService } from './auth.js';

export interface ServiceRegistry {
  database: IDatabaseService;
  storage: IStorageService;
  auth: IAuthService;
}

let services: ServiceRegistry | null = null;

export function registerServices(registry: ServiceRegistry): void {
  services = registry;
}

export function clearServices(): void {
  services = null;
}

function initializeServices(): ServiceRegistry {
  const database = createPostgresDatabase();
  const storage = new BlobStorageService(createBlobClientProvider());
  const auth = new JwtAuthService(database);
  return { database, storage, auth };
}

export function getServices(): ServiceRegistry {
  if (!services) services = initializeServices();
  return services;
}
