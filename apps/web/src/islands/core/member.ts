/** Who is reading, for an island: nothing until it is known. */

import { useEffect, useState } from "react";
import { loadMember, type Member } from "../../lib/member.ts";

export function useMember(): Member | "failed" | undefined {
  const [member, setMember] = useState<Member | "failed" | undefined>();
  useEffect(() => {
    let live = true;
    void loadMember().then((loaded) => {
      if (live) setMember(loaded ?? "failed");
    });
    return () => {
      live = false;
    };
  }, []);
  return member;
}
