export interface Inventory {
  sku: string;
  warehouseId?: string;
  warehouseName?: string;

  availableQuantity: number;
  reservedQuantity?: number;
  totalQuantity?: number;

  updatedAt?: string;
}