/** A week of sales at the person's payment service: completed sales and their totals. */
export interface SalesPeriod {
  count: number;
  /** One total per currency, in the currency's main unit (euros, not cents). */
  totals: { currency: string; amount: number }[];
}

/** Where the person's sales are read (084): Stripe, Chariow. Takes the opened credential. */
export interface SalesReader {
  readonly id: string;
  sales(credential: string, range: { from: Date; to: Date }): Promise<SalesPeriod>;
}
