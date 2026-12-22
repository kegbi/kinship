/**
 * Who somebody is to this person. The other one is found by name, or added
 * with the name that was typed; one word says what they are to each other,
 * and their own page then says it from their side.
 */

import { useCallback, useRef, useState } from "react";
import {
  createPerson,
  createRelatedPersonRelationship,
  createRelationship,
  deleteRelationship,
  listRelationshipTypes,
  type RelationshipType,
  updateRelationship,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { type ApiCall, useApi } from "../../../islands/core/index.ts";
import { addIcon } from "../../../lib/icons.ts";
import { sentence } from "../../../lib/when.ts";
import { ChoicePicker, drawPerson } from "../../add/choice-picker.tsx";
import type { PersonChoice } from "../../add/contact-draft.ts";
import { FormRow } from "../../add/form-row.tsx";
import { findPeople } from "../../add/options.ts";
import { splitName } from "../../people/create/create.ts";
import { type KinWord, kinWords } from "../family.ts";
import { usePerson, useWrite } from "../person-context.ts";

/** Somebody who is only typed yet; saving adds them. */
const NEW_PERSON = "new:";

/** More pages than the kinds of relationship ever have. */
const PAGE_LIMIT = 10;

function useTypes(workspaceId: string) {
  const read: ApiCall<readonly RelationshipType[]> = useCallback(async () => {
    const found: RelationshipType[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < PAGE_LIMIT; page++) {
      const answer = await listRelationshipTypes(
        cursor ? { cursor } : {},
        workspaceId,
      );
      if (!answer.ok) return answer;
      found.push(...answer.value.options);
      cursor = answer.value.nextCursor;
      if (!cursor) break;
    }
    return { ok: true, value: found };
  }, [workspaceId]);
  return useApi(read);
}

const keyOf = (word: KinWord) => `${word.typeId} ${word.reversed}`;

export function RelationshipDialog(
  { id }: { readonly id?: string | undefined },
) {
  const { close, firstName, member, personId, rail } = usePerson();
  const { workspaceId } = member;
  const { busy, problem, refuse, write } = useWrite();
  const relationship = rail.relationships.status === "ready"
    ? rail.relationships.value.list.relationships.find((one) => one.id === id)
    : undefined;
  const types = useTypes(workspaceId);
  const [who, setWho] = useState<readonly PersonChoice[]>([]);
  const [anyway, setAnyway] = useState(false);
  const requestId = useRef(crypto.randomUUID());

  // An existing one keeps its direction; only its word changes.
  const reversed = relationship !== undefined &&
    relationship.fromPersonId !== personId;
  const current: KinWord | undefined = relationship && {
    label: relationship.display.label,
    reversed,
    typeId: relationship.relationshipTypeId,
  };
  const offered = relationship
    ? (types.data ?? []).map((type) => ({
      label: reversed ? type.reverseLabel : type.forwardLabel,
      reversed,
      typeId: type.id,
    }))
    : kinWords(types.data ?? []);
  const words = current &&
      !offered.some(({ typeId }) => typeId === current.typeId)
    ? [current, ...offered]
    : offered;
  const [picked, setPicked] = useState(current ? keyOf(current) : "");
  const word = words.find((one) => keyOf(one) === picked);

  const find =
    (search: string): ApiCall<readonly PersonChoice[]> => async (signal) => {
      const found = await findPeople(member)(search)(signal);
      if (!found.ok) return found;
      const others = found.value.filter((one) => one.id !== personId);
      return {
        ok: true,
        value: search
          ? [...others, { id: `${NEW_PERSON}${search}`, name: search }]
          : others,
      };
    };

  /** Adds the typed name; answers who it is, or that it is all done. */
  const addPerson = async (name: string, { reversed, typeId }: KinWord) => {
    const { familyName, givenName } = splitName(name);
    const person = {
      ...(anyway ? { duplicateOverride: true } : {}),
      ...(familyName ? { familyName } : {}),
      givenName,
      isPartial: false,
    };
    const explain = ({ code }: { readonly code?: string }) => {
      if (!code?.endsWith("possible_duplicate")) return undefined;
      setAnyway(true);
      return `There is already somebody called ${name}. Choose them instead, or press Save again to add another.`;
    };
    if (!reversed) {
      const saved = await write(
        () =>
          createRelatedPersonRelationship(personId, {
            person,
            relationshipTypeId: typeId,
          }, workspaceId),
        { explain, unkeyed: true },
      );
      return saved && "done";
    }
    const made = await write(
      () =>
        createPerson(
          { ...person, requestId: requestId.current },
          workspaceId,
        ),
      { explain },
    );
    if (!made) return undefined;
    // They are here now, so a second try does not add them again.
    setWho([{ id: made.person.id, name }]);
    return made.person.id;
  };

  const save = async () => {
    const [other] = who;
    if (types.status === "problem" || types.status === "unavailable") {
      return refuse(
        "The words to choose from didn’t load. Close this and open it again.",
      );
    }
    if (!relationship && !other) return refuse("Choose who it is.");
    if (!word) return refuse(`Choose who they are to ${firstName}.`);
    if (relationship) {
      if (word.typeId === current?.typeId) return close();
      const saved = await write(() =>
        updateRelationship(personId, relationship.id, {
          expectedUpdatedAt: relationship.updatedAt,
          relationshipTypeId: word.typeId,
        }, workspaceId)
      );
      return saved && close("family");
    }
    const otherId = other!.id.startsWith(NEW_PERSON)
      ? await addPerson(other!.name, word)
      : other!.id;
    if (!otherId) return;
    if (otherId === "done") return close("family");
    const [from, target] = word.reversed
      ? [otherId, personId]
      : [personId, otherId];
    const saved = await write(() =>
      createRelationship(from, {
        relationshipTypeId: word.typeId,
        targetPersonId: target,
      }, workspaceId)
    );
    if (saved) close("family");
  };

  const name = relationship?.display.name ?? "Somebody";
  return (
    <FormDialog
      busy={busy}
      dirty={who.length > 0 ||
        word !== undefined && relationship !== undefined &&
          word.typeId !== current?.typeId}
      onClose={() => close()}
      onSave={() => void save()}
      problem={problem}
      remove={relationship
        ? {
          detail: `${name} stays in Kinship. Only the link between them goes.`,
          label: "Remove",
          onRemove: () =>
            void write(() =>
              deleteRelationship(personId, relationship.id, {
                expectedUpdatedAt: relationship.updatedAt,
              }, workspaceId)
            ).then((gone) => gone && close("family")),
          question: `Remove ${name} from ${firstName}’s people?`,
        }
        : undefined}
      title={relationship ? name : "Family or friend"}
    >
      {relationship ? null : (
        <FormRow label="Who">
          <ChoicePicker
            addLabel="Choose or add someone"
            chosen={who}
            draw={(person) =>
              person.id.startsWith(NEW_PERSON)
                ? <Icon path={addIcon} />
                : drawPerson(person)}
            emptyText="Type a name."
            find={find}
            limit={1}
            onChange={(next) => {
              setWho(next);
              setAnyway(false);
            }}
          />
        </FormRow>
      )}
      <FormRow label="They are">
        <span>{firstName}’s</span>
        <select
          aria-label={`Who they are to ${firstName}`}
          className="chip"
          disabled={!types.data}
          onChange={(event) => setPicked(event.target.value)}
          value={picked}
        >
          {picked ? null : <option value="">Choose</option>}
          {words.map((one) => (
            <option key={keyOf(one)} value={keyOf(one)}>
              {sentence(one.label)}
            </option>
          ))}
        </select>
      </FormRow>
    </FormDialog>
  );
}
