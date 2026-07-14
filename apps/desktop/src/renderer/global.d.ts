import type { ProductApi } from '../preload/index';

declare global {
  interface Window {
    product: ProductApi;
  }
}

export {};
