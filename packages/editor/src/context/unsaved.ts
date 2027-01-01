/** Words typed and not saved: leaving them asks first. */
import { type RefObject, useEffect } from "react";
import { ask } from "../surfaces/Confirm.js";

/** Asks about what isn't saved; false when the person stays. */
export type Leave = () => Promise<boolean>;

/** Whether what `leave` guards may be left. */
export const mayLeave = async (leave: RefObject<Leave | null>): Promise<boolean> => (leave.current ? leave.current() : true);

const isChanged = (form: HTMLFormElement) =>
  [...form.elements].some((e) => (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) && e.value !== e.defaultValue);

/** Guards `form` while it is there. `save` saves what is typed and says whether it could. */
export function useUnsaved(leave: RefObject<Leave | null>, form: RefObject<HTMLFormElement | null>, save: (form: HTMLFormElement) => Promise<boolean>): void {
  useEffect(() => {
    const mine: Leave = async () => {
      const at = form.current;
      if (!at || !isChanged(at)) return true;
      const answer = await ask({ title: "Save your changes?", body: "They will be lost if you don't save them.", action: "Save", other: "Don't save" });
      if (answer === "other") return true;
      return answer === "action" && at.reportValidity() && (await save(at));
    };
    leave.current = mine;
    return () => {
      if (leave.current === mine) leave.current = null;
    };
  });
}
