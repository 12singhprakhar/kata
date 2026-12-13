export type Listing = {
  id: number;
  code: string;
  name: string;
  category: string;
  venue: string;
  starts_at: string;
  price_minor: number;
  available_seats: number;
};
export const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
