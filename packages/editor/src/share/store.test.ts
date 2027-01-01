import { describe, expect, it } from "vitest";
import { linkPicks } from "./store.js";

const page = (id: string, route: string, name = id) => ({ id, name, route, width: 1280, height: 800 });
const canvas = [page("home", "/"), page("about", "/about"), page("invoices", "/invoices"), page("empty", "/invoices?state=empty"), page("new", "/new")];

describe("the pages a link has", () => {
  it.each([
    ["the same routes", [page("invoices", "/invoices")], ["invoices"], 0],
    ["a state of a page", [page("empty", "/invoices?state=empty")], ["empty"], 0],
    ["a route without its query, told apart by name", [page("empty", "/invoices")], ["empty"], 0],
    ["a page and its state, both without a query", [page("empty", "/invoices"), page("invoices", "/invoices")], ["empty", "invoices"], 0],
    ["files for routes", [page("home", "/index.html"), page("about", "/about.html")], ["home", "about"], 0],
    ["a renamed page", [page("x", "/about", "Old name")], ["about"], 0],
    ["a page that is gone", [page("home", "/"), page("gone", "/gone")], ["home"], 1],
  ])("%s", (_, inLink, chosen, lost) => {
    const got = linkPicks(canvas, inLink);
    expect([[...got.chosen].sort(), got.lost]).toEqual([[...chosen].sort(), lost]);
  });
});
