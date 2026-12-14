export interface Product {
  id?: string;
  externalId?: string;
  sku: string;
  name: string;
  description?: string;
  barcode?: string;
  brand?: string;
  category?: string;
  active: boolean;
  images?: string[];
  createdAt?: string;
  updatedAt?: string;
}