export const TICKET_REPOSITORY = Symbol('TicketRepository');

export interface TicketView {
  protocol: string;
  status: 'opened' | 'existing';
}

export interface TicketRepository {
  /** Abre um chamado ou devolve o aberto do lojista (um por lojista, garantido pelo banco). */
  openOrGet(merchantId: string, reason: string): Promise<TicketView>;
}
