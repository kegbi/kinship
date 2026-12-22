/**
 * Who the person is: their names, their picture, and the two things that end
 * a page, deleting it and making it one with somebody else's.
 */

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  deletePerson,
  editPerson,
  getPersonDeletionImpact,
  removePersonAvatar,
  replacePersonAvatar,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Avatar } from "@/components/ui/avatar.tsx";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { toast, useApi } from "../../../islands/core/index.ts";
import { nameInitials } from "../../../lib/person-name.ts";
import { MergeDialog } from "../../people/merge/merge-dialog.tsx";
import { usePerson, useWrite } from "../person-context.ts";
import { Check, textOf } from "./fields.tsx";
import { PICTURES } from "./file-dialogs.tsx";
import { useClosing } from "./use-closing.ts";

const NOT_A_PICTURE = "Choose a JPEG, PNG, or WebP picture.";
/** The most a picture of a person may have. */
const PICTURE_LIMIT = 1024 * 1024;

const isPicture = ({ type }: File) => PICTURES.split(",").includes(type);

export function EditDialog() {
  const {
    close,
    firstName,
    genderOptions,
    member: { workspaceId },
    open,
    person,
    rail,
  } = usePerson();
  const { busy, problem, refuse, write } = useWrite();

  const save = async (fields: FormData) => {
    const givenName = textOf(fields, "givenName");
    const familyName = textOf(fields, "familyName");
    const nickname = textOf(fields, "nickname");
    if (!givenName && !familyName && !nickname) {
      return refuse("Write at least one name.");
    }
    const isDeceased = fields.has("deceased");
    const saved = await write(() =>
      editPerson(person.id, {
        description: textOf(fields, "description"),
        expectedUpdatedAt: person.updatedAt,
        familyName,
        ...(genderOptions.length > 0
          ? { genderOptionId: textOf(fields, "gender") }
          : {}),
        givenName,
        isDeceased,
        isPartial: fields.has("partial") || !givenName,
        middleName: textOf(fields, "middleName"),
        nickname,
      }, workspaceId)
    );
    if (!saved) return;
    const dated = rail["important-dates"].status === "ready" &&
      rail["important-dates"].value.dates.some(({ kind }) =>
        kind === "deceased"
      );
    // The day is asked for right away; leaving that dialog leaves it open.
    if (isDeceased && !person.isDeceased && !dated) {
      open({ is: "date", kind: "deceased" });
    } else close("head");
  };

  return (
    <FormDialog
      busy={busy}
      onClose={() => close()}
      onSave={(fields) => void save(fields)}
      problem={problem}
      title={`Edit ${firstName}`}
    >
      <div className="form-line">
        <label>
          First name
          <input
            autoComplete="off"
            defaultValue={person.givenName}
            maxLength={200}
            name="givenName"
          />
        </label>
        <label>
          Last name
          <input
            autoComplete="off"
            defaultValue={person.familyName}
            maxLength={200}
            name="familyName"
          />
        </label>
      </div>
      <div className="form-line">
        <label>
          Nickname
          <input
            autoComplete="off"
            defaultValue={person.nickname}
            maxLength={200}
            name="nickname"
          />
        </label>
        <label>
          Middle name
          <input
            autoComplete="off"
            defaultValue={person.middleName}
            maxLength={200}
            name="middleName"
          />
        </label>
      </div>
      <label>
        In a sentence
        <textarea
          defaultValue={person.description}
          maxLength={2000}
          name="description"
          placeholder="Friend from university, lives in Lisbon"
          rows={2}
        />
      </label>
      {genderOptions.length > 0
        ? (
          <label>
            Gender
            <select defaultValue={person.genderOptionId ?? ""} name="gender">
              <option value="">Not said</option>
              {genderOptions.map(({ id, name }) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </label>
        )
        : null}
      <div className="form-line">
        <Check defaultChecked={person.isPartial} name="partial">
          I don’t know their full name
        </Check>
        <Check defaultChecked={person.isDeceased} name="deceased">
          They have died
        </Check>
      </div>
    </FormDialog>
  );
}

export function PictureDialog() {
  const { close, firstName, member: { workspaceId }, name, person } =
    usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const [file, setFile] = useState<File | undefined>();
  const [seen, setSeen] = useState<string | undefined>();
  const { avatar } = person;
  // Kept but not shown: it is still being checked, or did not pass.
  const held = avatar?.hasStoredImage && !avatar.imageUrl;
  return (
    <FormDialog
      busy={busy}
      dirty={seen !== undefined}
      onClose={() => close()}
      onSave={() => {
        if (!file?.size) return refuse("Choose a picture first.");
        if (!isPicture(file)) return refuse(NOT_A_PICTURE);
        if (file.size > PICTURE_LIMIT) {
          return refuse(
            "That picture is larger than 1 MB. Choose a smaller one.",
          );
        }
        void write(() => replacePersonAvatar(person.id, file, workspaceId))
          .then((saved) => saved && close());
      }}
      problem={problem}
      remove={avatar?.hasStoredImage
        ? {
          detail: "Their initials stand there again.",
          label: "Remove picture",
          onRemove: () =>
            void write(() => removePersonAvatar(person.id, workspaceId))
              .then((gone) => gone && close()),
          question: `Remove ${firstName}’s picture?`,
        }
        : undefined}
      title={`${firstName}’s picture`}
    >
      <div className="picture">
        {seen
          ? <img alt="" className="picture-seen" src={seen} />
          : <Avatar avatar={avatar} initials={nameInitials(name)} size="xl" />}
        <label>
          Picture
          <input
            accept={PICTURES}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              setFile(chosen);
              if (!chosen || !isPicture(chosen)) return setSeen(undefined);
              const reader = new FileReader();
              reader.addEventListener(
                "load",
                () => setSeen(String(reader.result)),
              );
              reader.readAsDataURL(chosen);
            }}
            type="file"
          />
          <span className="hint">
            {held
              ? "The one that is there isn’t shown: it didn’t pass the safety check yet."
              : "JPEG, PNG, or WebP, up to 1 MB."}
          </span>
        </label>
      </div>
    </FormDialog>
  );
}

/** Deleting asks for the name, because it takes everything about them. */
export function DeleteDialog() {
  const { close, member: { workspaceId }, name, personId } = usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const { data, reload, status } = useApi(
    useCallback(
      () => getPersonDeletionImpact(personId, workspaceId),
      [personId, workspaceId],
    ),
  );
  // The question stays while what it is about is read once more.
  const [impact, setImpact] = useState(data?.impact);
  if (data && data.impact !== impact) setImpact(data.impact);
  const failed = status === "problem" || status === "unavailable";
  useClosing(failed && !impact, () => {
    toast("That didn’t open. Try again.", "error");
    close();
  });
  if (!impact) return null;
  const { confirmation, person } = impact;
  return (
    <FormDialog
      busy={busy}
      destructive
      onClose={() => close()}
      onSave={(fields) => {
        if (textOf(fields, "confirmation") !== confirmation) {
          return refuse(`Write “${confirmation}” to delete them.`);
        }
        void write(
          () =>
            deletePerson(
              personId,
              { confirmation, expectedUpdatedAt: person.updatedAt },
              workspaceId,
            ),
          { last: true },
        ).then((gone) => {
          // Somebody may have changed them, and the next press is about that.
          if (!gone) return reload();
          // An open form with words in it would hold the page.
          flushSync(() => close());
          globalThis.location.assign(gone.next);
        });
      }}
      problem={problem}
      saveLabel="Delete"
      title={`Delete ${name}?`}
    >
      <p>
        They disappear from Kinship for everyone in this workspace, and can’t be
        brought back. What was written down about them is kept in the database,
        out of sight. If you only want them out of the way, archive them
        instead.
      </p>
      <label>
        <span>
          Write <b>{confirmation}</b> to delete them
        </span>
        <input autoComplete="off" name="confirmation" />
      </label>
    </FormDialog>
  );
}

export function MergePersonDialog() {
  const { close, member, person } = usePerson();
  const opener = useRef<HTMLElement | null>(
    document.querySelector<HTMLElement>("#person-more"),
  );
  return (
    <MergeDialog
      anchor={person}
      finalFocus={opener}
      nameOrder={member.nameOrder}
      onCancel={() => close()}
      onMerged={({ next }) => globalThis.location.assign(next)}
      roles={{
        anchor: "This page",
        other: "The other one",
      }}
      workspaceId={member.workspaceId}
    />
  );
}
