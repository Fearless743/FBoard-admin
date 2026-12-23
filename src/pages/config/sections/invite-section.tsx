import { useTranslation } from "react-i18next";
import { FieldRow } from "../field";
import { SectionCard } from "../section-card";
import { SectionSkeleton } from "../section-skeleton";
import { useConfigSection } from "../use-config-section";
import { useSectionData } from "../use-section-data";
import type { FieldDef } from "../schema";

const STANDALONE_SWITCHES = [
  "invite_force",
  "invite_never_expire",
  "commission_first_time_enable",
  "commission_auto_check_enable",
  "withdraw_close_enable",
];

const I18N_OVERRIDE: Record<string, string> = {
  commission_first_time_enable: "commission_first_time",
  commission_auto_check_enable: "commission_auto_check",
  withdraw_close_enable: "withdraw_close",
};

const NUMBER_FIELDS = ["invite_commission", "invite_gen_limit", "commission_withdraw_limit"];

export function InviteSection() {
  const { data, isLoading } = useSectionData("invite");
  if (isLoading || !data) return <SectionSkeleton />;
  return <InviteSectionBody data={data} />;
}

function InviteSectionBody({ data }: { data: Record<string, unknown> }) {
  const { t } = useTranslation();

  const switchMeta = (k: string) => {
    const i18nKey = I18N_OVERRIDE[k] ?? k;
    return {
      label: t(`settings.invite.${i18nKey}.title`),
      description: t(`settings.invite.${i18nKey}.description`, { defaultValue: "" }),
      placeholder: t(`settings.invite.${i18nKey}.placeholder`, { defaultValue: "" }),
    };
  };

  const switchFields: FieldDef[] = STANDALONE_SWITCHES.map((k) => {
    const meta = switchMeta(k);
    return { key: k, type: "switch", label: meta.label, description: meta.description };
  });

  const numberFields: FieldDef[] = NUMBER_FIELDS.map((k) => {
    const meta = switchMeta(k);
    return {
      key: k,
      type: "number",
      label: meta.label,
      description: meta.description,
      placeholder: meta.placeholder,
      min: 0,
    };
  });

  const withdrawMethodField: FieldDef = {
    key: "commission_withdraw_method",
    type: "tags",
    label: switchMeta("commission_withdraw_method").label,
    description: switchMeta("commission_withdraw_method").description,
    placeholder: switchMeta("commission_withdraw_method").placeholder,
  };

  const section = {
    key: "invite",
    title: t("settings.invite.title"),
    description: t("settings.invite.description"),
    fields: [...switchFields, ...numberFields, withdrawMethodField],
  };

  const { values, set, dirty, saving, reset } = useConfigSection(section, data, { autoSave: true });

  const renderNumberField = (key: string, placeholder?: string) => {
    const meta = switchMeta(key);
    return (
      <FieldRow
        key={key}
        field={{
          key,
          type: "number",
          label: meta.label,
          description: meta.description,
          placeholder: placeholder ?? meta.placeholder,
          min: 0,
        }}
        value={values[key]}
        onChange={(v) => set(key, v)}
      />
    );
  };

  return (
    <SectionCard
      title={section.title}
      description={section.description}
      dirty={dirty}
      saving={saving}
      autoSave
      onReset={reset}
    >
      <div className="space-y-2">
        {STANDALONE_SWITCHES.map((k) => {
          const meta = switchMeta(k);
          return (
            <FieldRow
              key={k}
              field={{ key: k, type: "switch", label: meta.label, description: meta.description }}
              value={values[k]}
              onChange={(v) => set(k, v)}
            />
          );
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {NUMBER_FIELDS.map((k) => renderNumberField(k))}
        <FieldRow
          field={{
            key: "commission_withdraw_method",
            type: "tags",
            label: switchMeta("commission_withdraw_method").label,
            description: switchMeta("commission_withdraw_method").description,
            placeholder: switchMeta("commission_withdraw_method").placeholder,
          }}
          value={values.commission_withdraw_method}
          onChange={(v) => set("commission_withdraw_method", v)}
        />
      </div>
    </SectionCard>
  );
}
