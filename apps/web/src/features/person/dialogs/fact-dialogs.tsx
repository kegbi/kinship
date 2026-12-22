/**
 * One detail about a person: how to reach them, where they live, what they
 * do, how you met, what they eat, their animals, their tags. A dialog asks
 * for the little that matters; what most leave out waits behind a button.
 */

import { type ReactNode, useId, useState } from "react";
import {
  createPersonalizationEntry,
  createProfileFact,
  deleteProfileFact,
  listPeopleTagOptions,
  type ProfileFactCreateInputBySection,
  type ProfileFactSectionId,
  type ProfileFactUpdateInputBySection,
  updateProfileFact,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { FormDialog } from "@/components/ui/form-dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { type ApiCall, settle } from "../../../islands/core/index.ts";
import { addIcon } from "../../../lib/icons.ts";
import { ChoicePicker, drawPerson } from "../../add/choice-picker.tsx";
import type { Choice, PersonChoice } from "../../add/contact-draft.ts";
import { FormRow } from "../../add/form-row.tsx";
import { findPeople } from "../../add/options.ts";
import { contactTypeFor, type Fact, factsOf, kindWords } from "../facts.ts";
import { problemWords, usePerson, useWrite } from "../person-context.ts";
import type { PersonBlock } from "../sections.ts";
import { Check, ChipChecks, Extra, filled, textOf } from "./fields.tsx";
import { useOptions } from "./use-options.ts";

const BLOCKS: Readonly<Record<ProfileFactSectionId, PersonBlock | undefined>> =
  {
    addresses: "contact",
    "contact-methods": "contact",
    "first-meeting": "met",
    "food-preferences": "know",
    pets: "pets",
    tags: undefined,
    work: "work",
  };

type Value<Section extends ProfileFactSectionId> = Omit<
  Fact<Section>["value"],
  "section"
>;

/** The detail being changed, as the page knows it now, and how it is saved. */
function useFact<Section extends ProfileFactSectionId>(
  section: Section,
  id: string | undefined,
) {
  const { close, member: { workspaceId }, person, personId, rail } =
    usePerson();
  const { busy, problem, refuse, write } = useWrite();
  const answer = rail[section];
  const records = answer.status === "ready"
    ? factsOf(answer.value.records, section)
    : [];
  const record = records.find((one) => one.id === id);
  const revision = { expectedPersonUpdatedAt: person.updatedAt };
  return {
    others: records.filter((one) => one !== record),
    record,
    refuse,
    /** What a dialog needs to know about saving and deleting. */
    form: {
      busy,
      onClose: () => close(),
      problem,
      remove: (label: string, question: string, detail?: ReactNode) =>
        record
          ? {
            detail,
            label,
            onRemove: () =>
              void write(() =>
                deleteProfileFact(personId, section, record.id, {
                  ...revision,
                  expectedUpdatedAt: record.updatedAt,
                  section,
                }, workspaceId)
              ).then((gone) => gone && close(BLOCKS[section])),
            question,
          }
          : undefined,
    },
    save: async (value: Value<Section>) => {
      const whole = { ...value, ...revision, section };
      const saved = await write(() =>
        record
          ? updateProfileFact(
            personId,
            section,
            record.id,
            {
              ...whole,
              expectedUpdatedAt: record.updatedAt,
              id: record.id,
            } as unknown as ProfileFactUpdateInputBySection[Section],
            workspaceId,
          )
          : createProfileFact(
            personId,
            section,
            whole as unknown as ProfileFactCreateInputBySection[Section],
            workspaceId,
          )
      );
      if (saved) close(BLOCKS[section]);
    },
  };
}

export function FactDialog(
  { id, section }: {
    readonly id?: string | undefined;
    readonly section: ProfileFactSectionId;
  },
) {
  switch (section) {
    case "addresses":
      return <AddressDialog id={id} />;
    case "contact-methods":
      return <ContactDialog id={id} />;
    case "first-meeting":
      return <MetDialog id={id} />;
    case "food-preferences":
      return <FoodDialog id={id} />;
    case "pets":
      return <PetDialog id={id} />;
    case "tags":
      return <TagsDialog />;
    case "work":
      return <WorkDialog id={id} />;
  }
}

interface ById {
  readonly id: string | undefined;
}

const OPTIONS_FAILED =
  "What there is to choose from didn’t load. Close this and open it again.";
const OPTIONS_LOADING =
  "What there is to choose from is still on its way. Press Save again in a moment.";

/** The chosen labels, with those this list cannot name kept as they are. */
function labelsOf(
  fields: FormData,
  known: readonly { readonly id: string }[],
  before: readonly string[] = [],
): readonly string[] {
  return [
    ...fields.getAll("label").map(String),
    ...before.filter((id) => !known.some((label) => label.id === id)),
  ];
}

function Labels(
  { chosen, labels }: {
    readonly chosen: readonly string[];
    readonly labels: readonly { readonly id: string; readonly name: string }[];
  },
) {
  return labels.length > 0
    ? (
      <FormRow label="Label">
        <ChipChecks choices={labels} chosen={chosen} name="label" />
      </FormRow>
    )
    : null;
}

function ContactDialog({ id }: ById) {
  const { form, others, record, refuse, save } = useFact(
    "contact-methods",
    id,
  );
  const value = record?.value;
  const options = useOptions("contact-methods", record?.selectedOptions);
  const types = options.of("contact-type");
  const labels = options.of("contact-label");
  const [typed, setTyped] = useState(value?.value ?? "");
  const [picked, setPicked] = useState(value?.typeId ?? "");
  // What is written says what it is, until the member says otherwise.
  const typeId = picked || contactTypeFor(typed, types) || "";
  const alike = others.some((other) => other.value.typeId === typeId);
  return (
    <FormDialog
      {...form}
      onSave={(fields) => {
        const text = textOf(fields, "value");
        if (!text) return refuse("Write the number, address, or link.");
        if (options.is !== "ready") {
          return refuse(
            options.is === "loading" ? OPTIONS_LOADING : OPTIONS_FAILED,
          );
        }
        if (!typeId) return refuse("Choose what kind of contact it is.");
        void save({
          ...filled(fields, ["notes"]),
          isPrimary: alike ? fields.has("first") : true,
          labelIds: [...labelsOf(fields, labels, value?.labelIds)],
          typeId,
          value: text,
        });
      }}
      problem={form.problem ||
        (options.is === "failed" ? OPTIONS_FAILED : undefined)}
      remove={form.remove("Delete contact", `Delete ${value?.value}?`)}
      title={record ? "Edit contact" : "Add a contact"}
    >
      <label>
        Phone, email, or link
        <input
          autoComplete="off"
          defaultValue={value?.value}
          maxLength={2000}
          name="value"
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <FormRow label="Kind">
        <select
          aria-label="Kind"
          className="chip"
          disabled={options.is !== "ready"}
          onChange={(event) => setPicked(event.target.value)}
          value={typeId}
        >
          {typeId ? null : <option value="">Choose</option>}
          {types.map((type) => (
            <option key={type.id} value={type.id}>{type.name}</option>
          ))}
        </select>
      </FormRow>
      <Labels chosen={value?.labelIds ?? []} labels={labels} />
      {alike
        ? (
          <Check defaultChecked={value?.isPrimary ?? false} name="first">
            Use this one first
          </Check>
        )
        : null}
      <Extra label="Note" shown={Boolean(value?.notes)}>
        <label>
          Note
          <textarea
            defaultValue={value?.notes}
            maxLength={2000}
            name="notes"
            rows={2}
          />
        </label>
      </Extra>
    </FormDialog>
  );
}

const PLACE = [
  "street",
  "postalCode",
  "city",
  "region",
  "country",
  "displayName",
] as const;

function AddressDialog({ id }: ById) {
  const { form, others, record, refuse, save } = useFact("addresses", id);
  const value = record?.value;
  const options = useOptions("addresses", record?.selectedOptions);
  const labels = options.of("contact-label");
  return (
    <FormDialog
      {...form}
      onSave={(fields) => {
        const place = filled(fields, PLACE);
        if (Object.keys(place).length === 0) {
          return refuse("Write at least a city, a street, or a name.");
        }
        void save({
          ...place,
          isPrimary: others.length > 0 ? fields.has("first") : true,
          labelIds: [...labelsOf(fields, labels, value?.labelIds)],
        });
      }}
      remove={form.remove("Delete address", "Delete this address?")}
      title={record ? "Edit address" : "Add an address"}
    >
      <label>
        Street and number
        <input defaultValue={value?.street} maxLength={500} name="street" />
      </label>
      <div className="form-line">
        <label>
          Postal code
          <input
            defaultValue={value?.postalCode}
            maxLength={50}
            name="postalCode"
          />
        </label>
        <label>
          City
          <input defaultValue={value?.city} maxLength={200} name="city" />
        </label>
      </div>
      <div className="form-line">
        <label>
          Region or state
          <input defaultValue={value?.region} maxLength={200} name="region" />
        </label>
        <label>
          Country
          <input
            defaultValue={value?.country}
            maxLength={200}
            name="country"
          />
        </label>
      </div>
      <Labels chosen={value?.labelIds ?? []} labels={labels} />
      {others.length > 0
        ? (
          <Check defaultChecked={value?.isPrimary ?? false} name="first">
            Use this one first
          </Check>
        )
        : null}
      <Extra label="Name for this place" shown={Boolean(value?.displayName)}>
        <label>
          Name for this place
          <input
            defaultValue={value?.displayName}
            maxLength={200}
            name="displayName"
            placeholder="The cabin"
          />
        </label>
      </Extra>
    </FormDialog>
  );
}

function WorkDialog({ id }: ById) {
  const { form, record, refuse, save } = useFact("work", id);
  const value = record?.value;
  const organizations = useOptions("work", record?.selectedOptions)
    .of("organization");
  const [now, setNow] = useState(value?.isCurrent ?? true);
  const list = useId();
  return (
    <FormDialog
      {...form}
      onSave={(fields) => {
        const title = textOf(fields, "title");
        if (!title) return refuse("Write what they do.");
        const where = textOf(fields, "where");
        const known = organizations.find(({ name }) =>
          name.toLocaleLowerCase() === where.toLocaleLowerCase()
        );
        const { endOn, ...rest } = filled(fields, [
          "description",
          "endOn",
          "startOn",
        ]);
        if (rest.startOn && endOn && endOn < rest.startOn) {
          return refuse("It ended before it started. Check the two days.");
        }
        void save({
          ...rest,
          ...(endOn && !now ? { endOn } : {}),
          isCurrent: now,
          ...(known
            ? { organizationId: known.id }
            : where
            ? { organizationName: where }
            : {}),
          title,
        });
      }}
      remove={form.remove("Delete work", `Delete “${value?.title}”?`)}
      title={record ? "Edit work" : "Add work"}
    >
      <div className="form-line">
        <label>
          What they do
          <input
            defaultValue={value?.title}
            maxLength={200}
            name="title"
            placeholder="Product designer"
          />
        </label>
        <label>
          Where
          <input
            autoComplete="off"
            defaultValue={value?.organizationName}
            list={list}
            maxLength={200}
            name="where"
            placeholder="Acme Studio"
          />
        </label>
      </div>
      <datalist id={list}>
        {organizations.map((organization) => (
          <option key={organization.id} value={organization.name} />
        ))}
      </datalist>
      <Check defaultChecked={now} name="now" onChange={setNow}>
        They work there now
      </Check>
      <div className="form-line">
        <label>
          Since
          <input defaultValue={value?.startOn} name="startOn" type="date" />
        </label>
        {now ? null : (
          <label>
            Until
            <input defaultValue={value?.endOn} name="endOn" type="date" />
          </label>
        )}
      </div>
      <Extra label="About it" shown={Boolean(value?.description)}>
        <label>
          About it
          <textarea
            defaultValue={value?.description}
            maxLength={2000}
            name="description"
            rows={3}
          />
        </label>
      </Extra>
    </FormDialog>
  );
}

function MetDialog({ id }: ById) {
  const { member, personId } = usePerson();
  const { form, record, refuse, save } = useFact("first-meeting", id);
  const value = record?.value;
  const introducedBy = value?.introducedByPersonId;
  const [through, setThrough] = useState<readonly PersonChoice[]>(
    introducedBy
      ? [{
        id: introducedBy,
        name: record?.selectedOptions?.find(({ id }) => id === introducedBy)
          ?.name ?? "Someone",
      }]
      : [],
  );
  return (
    <FormDialog
      {...form}
      dirty={through[0]?.id !== introducedBy}
      onSave={(fields) => {
        const words = filled(fields, ["notes", "placeText"]);
        const [person] = through;
        if (Object.keys(words).length === 0 && !person) {
          return refuse("Write where or how you met.");
        }
        void save({
          ...words,
          ...(person ? { introducedByPersonId: person.id } : {}),
        });
      }}
      remove={form.remove("Delete this", "Delete how you met?")}
      title="How you met"
    >
      <label>
        Where
        <input
          defaultValue={value?.placeText}
          maxLength={500}
          name="placeText"
          placeholder="At a friend’s wedding"
        />
      </label>
      <label>
        What happened
        <textarea
          defaultValue={value?.notes}
          maxLength={2000}
          name="notes"
          rows={3}
        />
      </label>
      <FormRow label="Through">
        <ChoicePicker
          addLabel="Who introduced you"
          chosen={through}
          draw={drawPerson}
          emptyText="Nobody by that name."
          find={(search) => async (signal) => {
            const found = await findPeople(member)(search)(signal);
            return found.ok
              ? {
                ok: true,
                value: found.value.filter((one) => one.id !== personId),
              }
              : found;
          }}
          limit={1}
          onChange={setThrough}
        />
      </FormRow>
    </FormDialog>
  );
}

function FoodDialog({ id }: ById) {
  const { form, record, refuse, save } = useFact("food-preferences", id);
  return (
    <FormDialog
      {...form}
      onSave={(fields) => {
        const foodPreferences = textOf(fields, "food");
        if (!foodPreferences) return refuse("Write something first.");
        void save({ foodPreferences });
      }}
      remove={form.remove("Delete this", "Delete what they eat?")}
      title="Food"
    >
      <label>
        What they like or can’t have
        <textarea
          defaultValue={record?.value.foodPreferences}
          maxLength={2000}
          name="food"
          placeholder="Allergic to peanuts&#10;Drinks tea, no coffee"
          rows={4}
        />
        <span className="hint">One thing on each line.</span>
      </label>
    </FormDialog>
  );
}

function PetDialog({ id }: ById) {
  const { form, record, refuse, save } = useFact("pets", id);
  const value = record?.value;
  const options = useOptions("pets", record?.selectedOptions);
  const kinds = options.of("pet-category");
  const [kind, setKind] = useState(value?.categoryId ?? "");
  return (
    <FormDialog
      {...form}
      dirty={kind !== (value?.categoryId ?? "")}
      onSave={(fields) => {
        const words = filled(fields, ["name", "notes"]);
        if (!words.name && !kind) {
          return refuse("Write its name, or choose what it is.");
        }
        void save({ ...words, ...(kind ? { categoryId: kind } : {}) });
      }}
      problem={form.problem ||
        (options.is === "failed" ? OPTIONS_FAILED : undefined)}
      remove={form.remove(
        "Delete pet",
        `Delete ${value?.name ?? "this pet"}?`,
      )}
      title={record ? "Edit pet" : "Add a pet"}
    >
      <label>
        Name
        <input defaultValue={value?.name} maxLength={200} name="name" />
      </label>
      <FormRow label="Kind">
        <select
          aria-label="Kind"
          className="chip"
          onChange={(event) => setKind(event.target.value)}
          value={kind}
        >
          <option value="">Not said</option>
          {kinds.map((one) => (
            <option key={one.id} value={one.id}>{kindWords(one.name)}</option>
          ))}
        </select>
      </FormRow>
      <Extra label="Note" shown={Boolean(value?.notes)}>
        <label>
          Note
          <textarea
            defaultValue={value?.notes}
            maxLength={2000}
            name="notes"
            rows={2}
          />
        </label>
      </Extra>
    </FormDialog>
  );
}

/** A tag that is only typed yet; it is made when the tags are saved. */
const NEW_TAG = "new:";

const ids = (tags: readonly Choice[]) => tags.map(({ id }) => id).join();

/** What a tag says, whatever its case, spaces, and dashes. */
const tagWords = (name: string) =>
  name.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The tag that is here already and says the same as `name`. */
async function sameTag(
  name: string,
  workspaceId: string,
): Promise<Choice | undefined> {
  const words = tagWords(name);
  const [search] = words.toSorted((one, other) => other.length - one.length);
  if (!search) return undefined;
  const { data } = await settle(() =>
    listPeopleTagOptions({ search }, workspaceId)
  );
  return data?.options.find((tag) =>
    tagWords(tag.name).join() === words.join()
  );
}

function TagsDialog() {
  const { close, member, person, rail } = usePerson();
  const [record] = rail.tags.status === "ready"
    ? factsOf(rail.tags.value.records, "tags")
    : [];
  const { form, refuse, save } = useFact("tags", record?.id);
  const before = (record?.value.tagIds ?? []).map((id) => ({
    id,
    name:
      [...record?.selectedOptions ?? [], ...person.tags].find((tag) =>
        tag.id === id
      )?.name ?? "Tag",
  }));
  const [tags, setTags] = useState<readonly Choice[]>(before);
  const [making, setMaking] = useState(false);
  const mayAdd = member.role !== "member";

  const find = (search: string): ApiCall<readonly Choice[]> => async () => {
    const answer = await listPeopleTagOptions(
      search ? { search } : {},
      member.workspaceId,
    );
    if (!answer.ok) return answer;
    const { options } = answer.value;
    const isNew = search &&
      !options.some(({ name }) =>
        name.toLocaleLowerCase() === search.toLocaleLowerCase()
      );
    return {
      ok: true,
      value: isNew && mayAdd
        ? [...options, { id: `${NEW_TAG}${search}`, name: search }]
        : options,
    };
  };

  const submit = async () => {
    if (ids(tags) === ids(before)) return close();
    const tagIds: string[] = [];
    setMaking(true);
    for (const { id, name } of tags) {
      if (!id.startsWith(NEW_TAG)) {
        tagIds.push(id);
        continue;
      }
      const made = await settle(() =>
        createPersonalizationEntry("tags", { name }, member.workspaceId)
      );
      const isTaken = made.problem?.code === "personalization_duplicate";
      const tag = made.data
        ? { id: made.data.entry.id, name }
        : isTaken
        ? await sameTag(name, member.workspaceId)
        : undefined;
      if (!tag) {
        setMaking(false);
        return refuse(
          isTaken
            ? `“${name}” is too much like a tag that is here already. Choose that one, or write this one differently.`
            : problemWords(made.problem),
        );
      }
      if (!tagIds.includes(tag.id)) tagIds.push(tag.id);
      // It exists now, so a second try does not make it again.
      setTags((all) => all.map((one) => one.id === id ? tag : one));
    }
    setMaking(false);
    await save({ tagIds });
  };

  return (
    <FormDialog
      {...form}
      busy={form.busy || making}
      dirty={ids(tags) !== ids(before)}
      onSave={() => void submit()}
      remove={undefined}
      title="Tags"
    >
      <ChoicePicker
        addLabel="Tag"
        chosen={tags}
        draw={({ id }) =>
          id.startsWith(NEW_TAG) ? <Icon path={addIcon} /> : null}
        emptyText={mayAdd
          ? "No tags yet. Type one to add it."
          : "No tag by that name."}
        find={find}
        limit={500}
        onChange={setTags}
      />
    </FormDialog>
  );
}
