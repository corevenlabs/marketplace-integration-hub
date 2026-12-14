import type { Currency } from '../types/currency.enum.js';

export enum InvoiceType {
  ELECTRONIC_INVOICE = '33',
  EXEMPT_INVOICE = '34',
  ELECTRONIC_RECEIPT = '39',
  EXEMPT_RECEIPT = '41',
  ELECTRONIC_CREDIT_NOTE = '61',
  ELECTRONIC_DEBIT_NOTE = '56',
}

export interface Invoice {
  id?: string;
  externalId?: string;
  orderId: string;

  type: InvoiceType;
  folio?: string;

  customerTaxId?: string;
  currency: Currency;

  netAmount?: string;
  exemptAmount?: string;
  taxAmount?: string;
  totalAmount: string;

  issuedAt?: string;

  pdfUrl?: string;
  xmlUrl?: string;
}