export interface Merchant {
  id: string;
  name: string;
  region: string;
}

export interface Sale {
  soldOn: string; // YYYY-MM-DD, fuso de São Paulo
  method: 'debit' | 'credit' | 'pix';
  installments: number;
  amountCents: number;
  payoutOn: string; // YYYY-MM-DD
  status: 'scheduled' | 'paid';
}

export interface Terminal {
  model: string;
  serial: string;
  connection: 'wifi' | '4g';
  status: 'online' | 'offline';
  lastSeenAt: Date;
}

export interface Decline {
  terminalSerial: string;
  occurredAt: Date;
  amountCents: number;
  code: string;
  reason: string;
}
