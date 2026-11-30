import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCEPTED_ACCOUNT_EMAILS,
  REFUSED_BY_DOMAIN,
  REFUSED_BY_FORMAT,
  REFUSED_BY_PLUS,
} from "./account-email-cases";
import { PROGRAMMES, YEARS } from "./programmes";
import {
  CODE_LENGTH,
  codeError,
  emailError,
  normalizeCode,
  normalizeEmail,
  passwordError,
  ACCOUNT_EMAIL_ENDINGS,
  accountEmailError,
  validateCode,
  validateEmailOnly,
  validateLogin,
  validatePasswordReset,
  validateProfile,
  validateRegistration,
  validateAccountEmail,
} from "./validation";

const good = {
  email: "s.student@student.tudelft.nl",
  code: "12345678",
  password: "correct horse",
  programme: "CSE",
  year: "2",
};

describe("email", () => {
  it("is trimmed and lower-cased", () => {
    expect(normalizeEmail("  S.Student@Student.TUDelft.nl ")).toBe("s.student@student.tudelft.nl");
    expect(normalizeEmail(undefined)).toBe("");
    expect(normalizeEmail(42)).toBe("");
  });

  it.each(["a@student.tudelft.nl", "s.student@student.tudelft.nl", "first.last@student.tudelft.nl"])(
    "accepts %s",
    (email) => expect(emailError(email)).toBeUndefined(),
  );

  it.each(["first.last+tag@student.tudelft.nl", "first.last+tag@tudelft.nl"])(
    "refuses %s: a + part",
    (email) => expect(accountEmailError(email)).toBe("Use your TU Delft address without a + part."),
  );

  it.each(ACCEPTED_ACCOUNT_EMAILS)("accepts %s for an account, once normalised", (email) =>
    expect(accountEmailError(normalizeEmail(email))).toBeUndefined(),
  );

  it("names both endings in the domain message", () => {
    expect(ACCOUNT_EMAIL_ENDINGS).toBe("@student.tudelft.nl or @tudelft.nl");
  });

  it.each(REFUSED_BY_DOMAIN)("refuses %s with the domain message", (email) =>
    expect(accountEmailError(normalizeEmail(email))).toBe(
      "Use your TU Delft address, ending in @student.tudelft.nl or @tudelft.nl.",
    ),
  );

  it.each(REFUSED_BY_PLUS)("refuses %s with the plus message", (email) =>
    expect(accountEmailError(normalizeEmail(email))).toBe(
      "Use your TU Delft address without a + part.",
    ),
  );

  it.each(REFUSED_BY_FORMAT)("refuses %j as not an address", (email) =>
    expect(accountEmailError(normalizeEmail(email))).toBeTypeOf("string"),
  );

  it("accepts other addresses where no account is made (log in, password reset)", () => {
    expect(emailError("a@gmail.com")).toBeUndefined();
    expect(validateLogin({ email: "a@gmail.com", password: "x" }).ok).toBe(true);
    expect(validateEmailOnly({ email: "a@gmail.com" }).ok).toBe(true);
  });

  it("refuses other addresses where an account is made", () => {
    expect(validateAccountEmail({ email: "a@gmail.com" }).ok).toBe(false);
    expect(validateAccountEmail({ email: " A@Student.TUDelft.nl" })).toEqual({
      ok: true,
      data: { email: "a@student.tudelft.nl" },
    });
    const result = validateRegistration({
      email: "a@gmail.com",
      code: "12345678",
      password: "a good password",
      programme: "CSE",
      year: "1",
    });
    expect(result).toEqual({
      ok: false,
      errors: { email: "Use your TU Delft address, ending in @student.tudelft.nl or @tudelft.nl." },
    });
  });

  it.each(["a@gmail.com", "a@ewi.tudelft.nl", "a@tudelft.nl.evil.com", "a@nottudelft.nl"])(
    "refuses %s with the domain message",
    (email) =>
      expect(accountEmailError(email)).toBe(
        "Use your TU Delft address, ending in @student.tudelft.nl or @tudelft.nl.",
      ),
  );

  it.each(["", "plain", "@student.tudelft.nl", "a@", "a@b", "a b@student.tudelft.nl", "a@b@student.tudelft.nl", `${"a".repeat(250)}@student.tudelft.nl`])(
    "rejects %j",
    (email) => expect(emailError(email)).toBeTypeOf("string"),
  );
});

describe("password", () => {
  it("needs at least 8 characters", () => {
    expect(passwordError("")).toBe("Enter a password.");
    expect(passwordError("1234567")).toMatch(/at least 8/);
    expect(passwordError("12345678")).toBeUndefined();
  });

  it("is not trimmed: spaces are part of it", () => {
    expect(passwordError("        ")).toBeUndefined();
  });

  it("cannot be longer than what is stored", () => {
    expect(passwordError("a".repeat(72))).toBeUndefined();
    expect(passwordError("a".repeat(73))).toMatch(/too long/);
    // 25 characters, but 75 bytes.
    expect(passwordError("€".repeat(25))).toMatch(/too long/);
  });
});

describe("code", () => {
  it("ignores spaces", () => {
    expect(normalizeCode(" 1234 5678\n")).toBe("12345678");
  });

  it("is exactly CODE_LENGTH digits", () => {
    expect(CODE_LENGTH).toBe(8);
    expect(codeError("1".repeat(CODE_LENGTH))).toBeUndefined();
    expect(codeError("")).toMatch(/Enter the code/);
    for (const bad of ["1".repeat(CODE_LENGTH - 1), "1".repeat(CODE_LENGTH + 1), "1234567a", "１２３４５６７８", "123456"]) {
      expect(codeError(bad), bad).toMatch(/8 digits/);
    }
  });
});

describe("registration", () => {
  it("accepts a staff address", () => {
    expect(validateRegistration({ ...good, email: " J.Doe@TUDelft.nl " })).toEqual({
      ok: true,
      data: {
        email: "j.doe@tudelft.nl",
        code: "12345678",
        password: "correct horse",
        programme: "CSE",
        year: 2,
      },
    });
  });

  it("accepts a complete form and returns clean values", () => {
    expect(validateRegistration({ ...good, email: " S.Student@student.tudelft.nl " })).toEqual({
      ok: true,
      data: {
        email: "s.student@student.tudelft.nl",
        code: "12345678",
        password: "correct horse",
        programme: "CSE",
        year: 2,
      },
    });
  });

  it("reports every wrong field at once", () => {
    const result = validateRegistration({ email: "nope", code: "12", password: "short", programme: "", year: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(Object.keys(result.errors).sort()).toEqual(["code", "email", "password", "programme", "year"]);
    }
  });

  it("rejects a programme or year that is not offered", () => {
    for (const patch of [{ programme: "LAW" }, { programme: "cse" }, { year: "0" }, { year: "4" }, { year: "2.0" }, { year: " 2" }]) {
      expect(validateRegistration({ ...good, ...patch }).ok, JSON.stringify(patch)).toBe(false);
    }
  });

  it("survives fields that are missing or are not text", () => {
    const result = validateRegistration({ email: null, code: 12345678, password: undefined, programme: {}, year: 2 });
    expect(result.ok).toBe(false);
  });
});

describe("the programmes and years on offer", () => {
  it("match the programmes in the database migration", () => {
    const sql = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261124000001_tables.sql"), "utf8");
    for (const programme of PROGRAMMES) {
      expect(sql, programme.id).toContain(`('${programme.id}', '${programme.name}')`);
    }
    expect(sql.match(/^  \('[A-Z]+', '[^']+'\)[,;]$/gm)).toHaveLength(PROGRAMMES.length);
  });

  it("stay inside the years the database accepts", () => {
    for (const year of YEARS) expect(year >= 1 && year <= 5).toBe(true);
  });
});

describe("profile", () => {
  it("accepts an offered programme and year", () => {
    expect(validateProfile({ programme: "AE", year: "3" })).toEqual({ ok: true, data: { programme: "AE", year: 3 } });
  });

  it("names the field that is wrong", () => {
    expect(validateProfile({ programme: "AE", year: "9" })).toEqual({ ok: false, errors: { year: "Choose your year." } });
  });
});

describe("login", () => {
  it("only needs both fields: old, shorter passwords still work", () => {
    expect(validateLogin({ email: "A@student.tudelft.nl", password: "abc" })).toEqual({
      ok: true,
      data: { email: "a@student.tudelft.nl", password: "abc" },
    });
  });

  it("rejects an empty password or a wrong email", () => {
    expect(validateLogin({ email: "a@student.tudelft.nl", password: "" }).ok).toBe(false);
    expect(validateLogin({ email: "a", password: "abc" }).ok).toBe(false);
  });
});

describe("code forms", () => {
  it("email only", () => {
    expect(validateEmailOnly({ email: " A@Student.TUDelft.nl" })).toEqual({ ok: true, data: { email: "a@student.tudelft.nl" } });
    expect(validateEmailOnly({ email: "" }).ok).toBe(false);
  });

  it("verification needs the email and a well-formed code", () => {
    expect(validateCode({ email: "a@student.tudelft.nl", code: "1234 5678" })).toEqual({
      ok: true,
      data: { email: "a@student.tudelft.nl", code: "12345678" },
    });
    expect(validateCode({ email: "", code: "12345678" }).ok).toBe(false);
    expect(validateCode({ email: "a@student.tudelft.nl", code: "12" }).ok).toBe(false);
  });

  it("a password reset also needs a valid new password", () => {
    expect(validatePasswordReset({ email: "a@student.tudelft.nl", code: "12345678", password: "new password" }).ok).toBe(true);
    const result = validatePasswordReset({ email: "a@student.tudelft.nl", code: "1", password: "short" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["code", "password"]);
  });
});
