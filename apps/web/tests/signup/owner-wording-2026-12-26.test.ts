/* eslint-disable no-restricted-syntax -- a claim about the wording: the owner's approved Romanian sentences of 2026-12-26, which the catalogue is held against and cannot be asked for itself. */
import { describe, expect, it } from "vitest";

import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";

// The sentences the owner approved on 2026-12-26 (relayed), pinned word for word and not read back from the files, so
// that a reworded catalogue leaf fails here before it reaches a page. The Russian of the sign-up sentences is an agent's
// draft the owner has not read, so only its shape is held; the suspended page's Russian was given and is pinned.
const CYRILLIC = /\p{Script=Cyrillic}/u;

describe("the sign-up form's unknown outcome", () => {
  it("says in Romanian that nobody knows whether the request arrived, and to look in the mail first", () => {
    expect(ro.signUp.outcomeUnknown).toEqual({
      title: "Nu știm dacă cererea a ajuns.",
      body: "Verifică-ți e-mailul înainte să încerci din nou.",
    });
  });

  it("has a Russian draft in Cyrillic, a different pair of sentences from the failed request's", () => {
    const { title, body } = ru.signUp.outcomeUnknown;

    expect(CYRILLIC.test(title)).toBe(true);
    expect(CYRILLIC.test(body)).toBe(true);
    expect(title).not.toBe(ru.accountForm.requestFailedTitle);
    expect(body).not.toBe(ru.accountForm.requestFailedBody);
  });
});

describe("the confirmation page's words", () => {
  it("asks in Romanian for the mail's link to be opened again", () => {
    expect(ro.signUp.confirmation.reopenBody).toBe(
      "Deschide din nou link-ul din e-mail.",
    );
  });

  it("keeps the server's own link-expired answer in its old words", () => {
    expect(ro.signUp.confirmation.expiredBody).toBe(
      "A expirat sau nu este complet. Începe din nou ca să primești altul.",
    );
  });

  it("tells in Romanian that the terms changed, to read them again and to tick the agreement", () => {
    expect(ro.signUp.confirmation.errors.termsChanged).toBe(
      "Termenii s-au schimbat. Citește-i din nou și bifează acordul.",
    );
  });

  it("no longer tells the person to reload the page, in either language", () => {
    expect(ro.signUp.confirmation.errors.termsChanged).not.toMatch(
      /reîncarcă/i,
    );
    expect(ru.signUp.confirmation.errors.termsChanged).not.toMatch(
      /перезагрузи/i,
    );
  });
});

describe("the suspended organization's page", () => {
  it("says in Romanian that the page is unavailable for now, and to come back later", () => {
    expect(ro.designLoadError.suspendedTitle).toBe(
      "Această pagină nu este disponibilă momentan",
    );
    expect(ro.designLoadError.suspendedBody).toBe(
      "Te rugăm să revii mai târziu.",
    );
  });

  it("says the same in Russian", () => {
    expect(ru.designLoadError.suspendedTitle).toBe(
      "Эта страница временно недоступна",
    );
    expect(ru.designLoadError.suspendedBody).toBe("Пожалуйста, зайди позже.");
  });

  it("gives no reason and names no organization in either language", () => {
    for (const words of [ro.designLoadError, ru.designLoadError]) {
      const said = `${words.suspendedTitle} ${words.suspendedBody}`;
      expect(said).not.toMatch(/suspend|blocat|заблок|приостанов|\{/i);
    }
  });
});
