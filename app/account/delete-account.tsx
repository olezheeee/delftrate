"use client";

import { useActionState, useState } from "react";
import { Field, Messages } from "@/app/ui/form";
import styles from "@/app/ui/form.module.css";
import { deleteAccount, type AccountFormState } from "./actions";
import local from "./delete-account.module.css";
import { ReloadFlag, useReloadWhenGone } from "./reload";

const EMPTY: AccountFormState = {};

// The button stays disabled until "delete" is typed; the server checks it again.
export function DeleteAccount() {
  const [state, action, pending] = useActionState(deleteAccount, EMPTY);
  const [confirmation, setConfirmation] = useState("");
  useReloadWhenGone(state.gone);
  return (
    <section className={local.section} aria-labelledby="delete-account-heading">
      <h2 id="delete-account-heading" className={local.heading}>
        Delete account
      </h2>
      <p className={local.text}>
        This removes your account and every rating you gave. It cannot be undone.
      </p>
      <form action={action} className={styles.form}>
        <Messages state={state} />
        <ReloadFlag />
        <Field
          label="Type delete to confirm"
          name="confirmation"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <button type="submit" className={local.danger} disabled={confirmation !== "delete" || pending}>
          {pending ? "Deleting…" : "Delete account"}
        </button>
      </form>
    </section>
  );
}
