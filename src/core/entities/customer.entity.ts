export interface CustomerAddress {
  street: string;
  number?: string;
  apartment?: string;
  commune?: string;
  city?: string;
  region?: string;
  country: string;
  postalCode?: string;
}

export interface Customer {
  id?: string;
  externalId?: string;
  taxId?: string;
  firstName?: string;
  lastName?: string;
  businessName?: string;
  businessActivity?: string;
  email?: string;
  phone?: string;
  billingAddress?: CustomerAddress;
  shippingAddress?: CustomerAddress;
}