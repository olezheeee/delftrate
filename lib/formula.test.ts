import { describe, expect, it } from "vitest";
import { parseFormula, type FormulaPart } from "./formula";

const t = (text: string): FormulaPart => ({ type: "text", text });
const sub = (...parts: FormulaPart[]): FormulaPart => ({ type: "sub", parts });
const sup = (...parts: FormulaPart[]): FormulaPart => ({ type: "sup", parts });

// What would be shown as plain characters: the signs left in place and the drawn parts joined.
function flat(parts: FormulaPart[]): string {
  return parts.map((part) => (part.type === "text" ? part.text : `${part.type === "sub" ? "_" : "^"}<${flat(part.parts)}>`)).join("");
}

describe("parseFormula", () => {
  it("leaves text without _ or ^ as one piece", () => {
    expect(parseFormula("a plain line, 30° and ∫ f dx")).toEqual([t("a plain line, 30° and ∫ f dx")]);
    expect(parseFormula("")).toEqual([]);
  });

  describe("subscripts", () => {
    it("takes letters and digits", () => {
      expect(parseFormula("A_TM")).toEqual([t("A"), sub(t("TM"))]);
      expect(parseFormula("HALT_TM decides")).toEqual([t("HALT"), sub(t("TM")), t(" decides")]);
      expect(parseFormula("f_xy")).toEqual([t("f"), sub(t("xy"))]);
      expect(parseFormula("F_x + M_0")).toEqual([t("F"), sub(t("x")), t(" + M"), sub(t("0"))]);
      expect(parseFormula("V_max")).toEqual([t("V"), sub(t("max"))]);
      expect(parseFormula("σ_max")).toEqual([t("σ"), sub(t("max"))]);
      expect(parseFormula("x_ω")).toEqual([t("x"), sub(t("ω"))]);
      expect(parseFormula("(p - p_∞)/q_∞")).toEqual([t("(p - p"), sub(t("∞")), t(")/q"), sub(t("∞"))]);
      expect(parseFormula("V_∞,")).toEqual([t("V"), sub(t("∞")), t(",")]);
    });
    it("stops the run at anything else", () => {
      expect(parseFormula("F_x, y")).toEqual([t("F"), sub(t("x")), t(", y")]);
      expect(parseFormula("(I_xx)")).toEqual([t("(I"), sub(t("xx")), t(")")]);
    });
    it("takes a group in braces and does not show the braces", () => {
      expect(parseFormula("x_{n+1}")).toEqual([t("x"), sub(t("n+1"))]);
      expect(parseFormula("τ_{max,abs}")).toEqual([t("τ"), sub(t("max,abs"))]);
    });
    it("takes a base that is a bracket", () => {
      expect(parseFormula("[x]_B")).toEqual([t("[x]"), sub(t("B"))]);
    });
    it("nests", () => {
      expect(parseFormula("x_{n_1}")).toEqual([t("x"), sub(t("n"), sub(t("1")))]);
    });
  });

  describe("superscripts", () => {
    it("takes a whole number, with a minus sign", () => {
      expect(parseFormula("R^2")).toEqual([t("R"), sup(t("2"))]);
      expect(parseFormula("A^-1")).toEqual([t("A"), sup(t("-1"))]);
      expect(parseFormula("L^30 m")).toEqual([t("L"), sup(t("30")), t(" m")]);
    });
    it("takes one letter", () => {
      expect(parseFormula("A^T")).toEqual([t("A"), sup(t("T"))]);
      expect(parseFormula("x^n")).toEqual([t("x"), sup(t("n"))]);
      expect(parseFormula("e^x + 1")).toEqual([t("e"), sup(t("x")), t(" + 1")]);
    });
    it("leaves ^ followed by several letters as written", () => {
      expect(parseFormula("W^perp")).toEqual([t("W^perp")]);
    });
    it("takes a group in braces without showing it", () => {
      expect(parseFormula("x^{1/2}")).toEqual([t("x"), sup(t("1/2"))]);
      expect(parseFormula("e^{iθ}")).toEqual([t("e"), sup(t("iθ"))]);
      expect(parseFormula("(1 + x)^{n-1}")).toEqual([t("(1 + x)"), sup(t("n-1"))]);
    });
    it("takes a group in round brackets and shows the brackets", () => {
      expect(parseFormula("f^(9)(0)")).toEqual([t("f"), sup(t("(9)")), t("(0)")]);
      expect(parseFormula("f^(n)(0)")).toEqual([t("f"), sup(t("(n)")), t("(0)")]);
      expect(parseFormula("e^(x^2)")).toEqual([t("e"), sup(t("(x"), sup(t("2")), t(")"))]);
    });
    it("nests", () => {
      expect(parseFormula("e^{-x^2}")).toEqual([t("e"), sup(t("-x"), sup(t("2")))]);
    });
  });

  describe("both", () => {
    it("draws a subscript and a superscript in this order", () => {
      expect(parseFormula("∫_0^L w dx")).toEqual([t("∫"), sub(t("0")), sup(t("L")), t(" w dx")]);
      expect(parseFormula("Σ_{i=1}^n x_i")).toEqual([t("Σ"), sub(t("i=1")), sup(t("n")), t(" x"), sub(t("i"))]);
      expect(parseFormula("x_k^2")).toEqual([t("x"), sub(t("k")), sup(t("2"))]);
      expect(parseFormula("∫_0^∞ e^{-x} dx")).toEqual([t("∫"), sub(t("0")), sup(t("∞")), t(" e"), sup(t("-x")), t(" dx")]);
    });
  });

  describe("needs a base", () => {
    it("leaves a sign at the start or after a space", () => {
      expect(parseFormula("_x")).toEqual([t("_x")]);
      expect(parseFormula("^2")).toEqual([t("^2")]);
      expect(parseFormula("a _b and ^2")).toEqual([t("a _b and ^2")]);
    });
    it("leaves a sign with spaces around it", () => {
      expect(parseFormula("a ^ b")).toEqual([t("a ^ b")]);
      expect(parseFormula("a^ b")).toEqual([t("a^ b")]);
      expect(parseFormula("a_ b")).toEqual([t("a_ b")]);
    });
    it("leaves a sign at the end", () => {
      expect(parseFormula("a_")).toEqual([t("a_")]);
      expect(parseFormula("a^")).toEqual([t("a^")]);
    });
  });

  describe("names in programs", () => {
    it("draws no subscript in an identifier", () => {
      expect(parseFormula("my_list")).toEqual([t("my_list")]);
      expect(parseFormula("io_uring is fast")).toEqual([t("io_uring is fast")]);
      expect(parseFormula("my_list_x")).toEqual([t("my_list_x")]);
    });
    it("still draws a subscript after the names of functions", () => {
      expect(parseFormula("log_b")).toEqual([t("log"), sub(t("b"))]);
      expect(parseFormula("log_2 n")).toEqual([t("log"), sub(t("2")), t(" n")]);
      expect(parseFormula("lim_n")).toEqual([t("lim"), sub(t("n"))]);
      expect(parseFormula("max_ab")).toEqual([t("max"), sub(t("ab"))]);
      expect(parseFormula("min_xy sup_xy inf_xy")).toEqual([
        t("min"), sub(t("xy")), t(" sup"), sub(t("xy")), t(" inf"), sub(t("xy")),
      ]);
    });
    it("draws a subscript when the base is short, capital or the run is short", () => {
      expect(parseFormula("a_bc")).toEqual([t("a"), sub(t("bc"))]);
      expect(parseFormula("Cl_max")).toEqual([t("Cl"), sub(t("max"))]);
      expect(parseFormula("ab_c")).toEqual([t("ab"), sub(t("c"))]);
      expect(parseFormula("ab_cD")).toEqual([t("ab"), sub(t("cD"))]);
    });
    it("draws nothing where two underscores meet", () => {
      expect(parseFormula("__init__")).toEqual([t("__init__")]);
      expect(parseFormula("call __init__ first")).toEqual([t("call __init__ first")]);
      expect(parseFormula("x__y")).toEqual([t("x__y")]);
    });
    it("draws nothing when the run is followed by another underscore", () => {
      expect(parseFormula("a_b_c")).toEqual([t("a_b_c")]);
      expect(parseFormula("A_B_C and F_x")).toEqual([t("A_B_C and F"), sub(t("x"))]);
    });
  });

  describe("unbalanced braces", () => {
    it("leaves them as written", () => {
      expect(parseFormula("x_{n+1")).toEqual([t("x_{n+1")]);
      expect(parseFormula("x^{1/2")).toEqual([t("x^{1/2")]);
      expect(parseFormula("x^(n")).toEqual([t("x^(n")]);
      expect(parseFormula("x_{}")).toEqual([t("x_{}")]);
    });
    it("still draws what is fine after them", () => {
      expect(parseFormula("x_{n then y_k")).toEqual([t("x_{n then y"), sub(t("k"))]);
    });
  });

  it("never loses a character other than the braces and the signs it draws", () => {
    for (const text of ["F_{A,y} = q L^2 / 8", "p_t - p, V_EAS^2", "(T/T1)^(-g0/(a R))", "a ^ b _ c"]) {
      expect(flat(parseFormula(text)).replace(/[<>]/g, "").replace(/[_^]/g, "")).toBe(
        text.replace(/[{}_^]/g, ""),
      );
    }
  });
});
