import { createContext, useContext, useState } from "react";
import { DEALS } from "./data.js";

const Deals = createContext(null);
export const useDeals = () => useContext(Deals);

/** The deals live in memory: a reload brings the first ones back. */
export function DealsProvider({ children }) {
  const [deals, setDeals] = useState(DEALS);
  const move = (id, stage) => setDeals((now) => now.map((deal) => (deal.id === id ? { ...deal, stage } : deal)));
  return <Deals.Provider value={{ deals, move }}>{children}</Deals.Provider>;
}
