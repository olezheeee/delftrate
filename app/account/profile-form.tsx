"use client";

import { useActionState } from "react";
import { Messages, ProfileFields, SubmitButton } from "@/app/ui/form";
import styles from "@/app/ui/form.module.css";
import { completeProfile, type AccountFormState } from "./actions";
import { ReloadFlag, useReloadWhenGone } from "./reload";

const EMPTY: AccountFormState = {};

export function ProfileForm() {
  const [state, action] = useActionState(completeProfile, EMPTY);
  useReloadWhenGone(state.gone);
  return (
    <form action={action} className={styles.form}>
      <Messages state={state} />
      <ReloadFlag />
      <ProfileFields state={state} />
      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}
