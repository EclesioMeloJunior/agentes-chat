import { expect, test } from "bun:test";
import { asksFirst } from "../src/http/consent-region";

test("asked first: the EEA, the UK, Switzerland and a place it can't tell; nowhere else", () => {
  const asks = (country?: string) => asksFirst(new Headers(country === undefined ? {} : { "cf-ipcountry": country }));
  for (const country of ["DE", "FR", "RE", "NO", "IS", "LI", "GB", "CH", undefined, "", "XX", "T1"])
    expect([country, asks(country)]).toEqual([country, true]);
  for (const country of ["BR", "US", "JP", "TR", "AU"]) expect([country, asks(country)]).toEqual([country, false]);
});
