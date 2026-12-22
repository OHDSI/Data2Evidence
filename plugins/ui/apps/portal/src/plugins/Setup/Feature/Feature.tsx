import React, { FC, useCallback, useEffect, useMemo, useState } from "react";
import { ThemeProvider } from "@mui/material";
import { Button, PageHeader, Spinner, Switch, buildMuiTheme } from "ui-react";
import "ui-react/tokens.css";
import "ui-react/style.css";
import { useFeatures, invalidateFeatures } from "../../../hooks";
import { useFeedback, useTranslation } from "../../../contexts";
import { LanguageMappings } from "../../../contexts/app-context/hooks/use-translation";
import { api } from "../../../axios/api";
import { IFeature } from "../../../types";
import { FEATURE_GROUPS, HIDDEN_FEATURES } from "./featureLayout";
import "./Feature.scss";

const d2eTheme = buildMuiTheme();

type FeatureValues = Record<string, boolean>;

interface ShownRow {
  feature: string;
  name: string;
  description?: string;
}

interface ShownGroup {
  id: string;
  title: string;
  rows: ShownRow[];
}

const toValues = (features: IFeature[]): FeatureValues =>
  Object.fromEntries(features.map((f) => [f.feature, f.isEnabled]));

export const Feature: FC = () => {
  const { getText, i18nKeys } = useTranslation();
  const [features, loading, error] = useFeatures();
  const { setFeedback } = useFeedback();
  // `saved` is what the backend holds; `draft` is what the toggles show. They
  // differ only while there are changes that have not been saved.
  const [saved, setSaved] = useState<FeatureValues>({});
  const [draft, setDraft] = useState<FeatureValues>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const values = toValues(features);
    setSaved(values);
    setDraft(values);
  }, [features]);

  // Only for flags under "Other", which have no name in the page's layout.
  const getFeatureLabel = useCallback(
    (feat: IFeature): string => {
      if (feat.nameI18nKey && feat.nameI18nKey in i18nKeys) {
        return getText(feat.nameI18nKey as keyof LanguageMappings);
      }
      return feat.name ?? feat.feature;
    },
    [getText, i18nKeys]
  );

  const groups = useMemo((): ShownGroup[] => {
    const returned = new Set(features.map((f) => f.feature));
    const listed = new Set(FEATURE_GROUPS.flatMap((g) => g.rows.map((r) => r.feature)));

    const shown: ShownGroup[] = FEATURE_GROUPS.map((group) => ({
      id: group.id,
      title: getText(group.titleKey),
      // A listed flag the backend did not return (e.g. its plugin is not installed) is left out.
      rows: group.rows
        .filter((row) => returned.has(row.feature))
        .map((row) => ({
          feature: row.feature,
          name: getText(row.nameKey),
          description: row.descriptionKey ? getText(row.descriptionKey) : undefined,
        })),
    })).filter((group) => group.rows.length > 0);

    const others = features
      .filter((f) => !listed.has(f.feature) && !HIDDEN_FEATURES.includes(f.feature))
      .map((f) => ({ feature: f.feature, name: getFeatureLabel(f) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (others.length > 0) {
      shown.push({ id: "other", title: getText(i18nKeys.FEATURE__GROUP_OTHER), rows: others });
    }
    return shown;
  }, [features, getText, getFeatureLabel, i18nKeys]);

  const changed = useMemo(() => Object.keys(draft).filter((key) => draft[key] !== saved[key]), [draft, saved]);
  const hasChanges = changed.length > 0;

  const handleToggle = useCallback((feature: string, isEnabled: boolean) => {
    setDraft((current) => ({ ...current, [feature]: isEnabled }));
  }, []);

  const handleDiscard = useCallback(() => setDraft(saved), [saved]);

  const handleSave = useCallback(async () => {
    try {
      setSaving(true);
      // Only the flags that changed, so flags the page hides are never written.
      await api.systemPortal.setFeatures(changed.map((feature) => ({ feature, isEnabled: draft[feature] })));
      // useFeatures caches for the page load, so the write has to drop it or
      // every other reader keeps showing the flags as they were before this save.
      invalidateFeatures();
      setSaved(draft);
      setFeedback({ type: "success", message: getText(i18nKeys.FEATURE__SUCCESS), autoClose: 6000 });
    } catch (err: any) {
      console.error(err);

      if (err.data?.message) {
        setFeedback({ type: "error", message: err.data.message });
      } else {
        setFeedback({
          type: "error",
          message: getText(i18nKeys.FEATURE__ERROR),
          description: getText(i18nKeys.FEATURE__ERROR_DESCRIPTION),
        });
      }
    } finally {
      setSaving(false);
    }
  }, [changed, draft, getText, i18nKeys, setFeedback]);

  if (error) console.error(error.message);

  return (
    <ThemeProvider theme={d2eTheme}>
      <div className="feature">
        <div className="feature__card">
          <PageHeader
            overline={getText(i18nKeys.FEATURE__EYEBROW)}
            title={getText(i18nKeys.FEATURE__FEATURE_FLAGS)}
            description={getText(i18nKeys.FEATURE__SUBTITLE)}
            actions={
              <>
                <Button variant="secondary" disabled={!hasChanges || saving} onClick={handleDiscard}>
                  {getText(i18nKeys.FEATURE__DISCARD)}
                </Button>
                <Button disabled={!hasChanges} loading={saving} onClick={handleSave}>
                  {getText(i18nKeys.FEATURE__SAVE)}
                </Button>
              </>
            }
          />
          {loading ? (
            <Spinner center />
          ) : (
            <div className="feature__groups">
              {groups.map((group) => (
                <section key={group.id} className="feature__group" aria-labelledby={`feature-group-${group.id}`}>
                  <h2 id={`feature-group-${group.id}`} className="feature__group-title">
                    {group.title}
                  </h2>
                  <ul className="feature__list">
                    {group.rows.map((row) => (
                      <li key={row.feature} className="feature__row" data-testid={`feature-row-${row.feature}`}>
                        <div className="feature__text">
                          <span className="feature__name">{row.name}</span>
                          {row.description && <p className="feature__description">{row.description}</p>}
                        </div>
                        <Switch
                          checked={draft[row.feature] ?? false}
                          ariaLabel={row.name}
                          disabled={saving}
                          onChange={(isEnabled) => handleToggle(row.feature, isEnabled)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </ThemeProvider>
  );
};
