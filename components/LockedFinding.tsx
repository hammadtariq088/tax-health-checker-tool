"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, LockKeyhole, MessageCircle, X } from "lucide-react";
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/min";
import { send } from "../lib/client";
import s from "./locked.module.css";

const regions = new Intl.DisplayNames(["en"], { type: "region" });
const countries = getCountries()
  .map((country) => ({
    country,
    code: getCountryCallingCode(country),
    label: regions.of(country) ?? country,
  }))
  .sort((left, right) => left.label.localeCompare(right.label, "en"));

export function LockedFinding({ reportId }: { reportId?: string }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [country, setCountry] = useState<CountryCode>("PK");
  const [error, setError] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const busy = state === "sending";
  // Reports may contain many locked items. Mount country choices only for the active form.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    input.current?.focus();
  }, [open]);

  async function submit(form: HTMLFormElement) {
    if (pending.current || state === "done") return;
    const fields = new FormData(form);
    const number = String(fields.get("phone") ?? "").trim();
    const parsed = parsePhoneNumberFromString(number, {
      defaultCountry: country,
      extract: false,
    });
    if (
      !/^\+?[0-9 ()-]+$/.test(number) ||
      !parsed?.isPossible() ||
      parsed.countryCallingCode !== getCountryCallingCode(country)
    ) {
      setError("Enter a valid WhatsApp number for the selected country.");
      input.current?.focus();
      return;
    }
    pending.current = true;
    setError("");
    setState("sending");
    try {
      const response = await send<{ ok: boolean }>("leads", {
        country,
        number,
        consent: fields.has("consent"),
        reportId,
        website: fields.get("website"),
      });
      if (!response?.ok) throw Error("Unable to confirm your request.");
      form.reset();
      setState("done");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to submit your request. Please try again.",
      );
      setState("idle");
    } finally {
      pending.current = false;
    }
  }
  return (
    <>
      <button
        type="button"
        className={s.lock}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <LockKeyhole size={15} aria-hidden />
        Finding locked
      </button>
      {open && (
        <dialog
          onClose={() => setOpen(false)}
          ref={dialog}
          className={s.dialog}
          aria-labelledby={id}
          aria-describedby={id + "-description"}
        >
          <button
            type="button"
            className={s.close}
            aria-label="Close"
            onClick={() => dialog.current?.close()}
          >
            <X size={21} />
          </button>
          <div className={s.icon}>
            {state === "done" ? (
              <CheckCircle2 size={27} />
            ) : (
              <MessageCircle size={27} />
            )}
          </div>
          <h2 id={id}>Get Your Detailed Tax Report</h2>
          {state === "done" ? (
            <>
              <p id={id + "-description"} role="status">
                Thank you! Your request has been received. Our tax expert will
                contact you on WhatsApp shortly.
              </p>
              <button
                className="button"
                onClick={() => dialog.current?.close()}
              >
                Done
              </button>
            </>
          ) : (
            <>
              <p id={id + "-description"}>
                Enter your WhatsApp number and our tax expert will contact you
                regarding your additional findings.
              </p>
              <form
                method="post"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit(event.currentTarget);
                }}
              >
                <fieldset disabled={busy}>
                  <div className={s.numbers}>
                    <label>
                      Country code
                      <select
                        value={country}
                        onChange={(e) => {
                          setCountry(e.target.value as CountryCode);
                          setError("");
                        }}
                      >
                        {countries.map(({ country, label, code }) => (
                          <option key={country} value={country}>
                            {label} +{code}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      WhatsApp number
                      <input
                        ref={input}
                        type="tel"
                        name="phone"
                        inputMode="tel"
                        autoComplete="tel-national"
                        required
                        maxLength={32}
                        placeholder={
                          country === "PK" ? "300 1234567" : "Phone number"
                        }
                        onInput={() => setError("")}
                      />
                    </label>
                  </div>
                  <input
                    hidden
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                  />
                  <label className={s.consent}>
                    <input type="checkbox" name="consent" required />I agree to
                    be contacted by Tax Support Hub on WhatsApp regarding my tax
                    return review.
                  </label>
                  {error && (
                    <p role="alert" className={s.error}>
                      {error}
                    </p>
                  )}
                  <button className="button" aria-busy={busy}>
                    {busy ? "Sending request…" : "Request My Detailed Report"}
                  </button>
                </fieldset>
              </form>
            </>
          )}
        </dialog>
      )}
    </>
  );
}
