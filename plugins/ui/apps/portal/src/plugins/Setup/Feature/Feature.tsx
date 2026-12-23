import React, { FC, useCallback, useEffect, useMemo, useState } from "react";
import { ThemeProvider } from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { Button, PageHeader, Spinner, Switch, buildMuiTheme } from "ui-react";
import "ui-react/tokens.css";
import "ui-react/style.css";
import { useFeatures, invalidateFeatures } from "../../../hooks";
import { useFeedback, useTranslation } from "../../../contexts";
import { LanguageMappings } from "../../../contexts/app-context/hooks/use-translation";
import { api } from "../../../axios/api";
import { IFeature } from "../../../types";
import { FEATURE_GROUPS, FeatureRow, allLayoutRows } from "./featureLayout";
import "./Feature.scss";

const d2eTheme = buildMuiTheme();

type FeatureValues = Record<string, boolean>;

interface ShownRow {
  feature: string;
  name: string;
  description?: string;
  /** Shown indented under this row. Empty for a sub-feature and for a flag without any. */
  subFeatures: ShownRow[];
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
    const listed = new Set(allLayoutRows().map((r) => r.feature));
    const toShown = (row: FeatureRow, subFeatures: ShownRow[] = []): ShownRow => ({
      feature: row.feature,
      name: getText(row.nameKey),
      description: row.descriptionKey ? getText(row.descriptionKey) : undefined,
      subFeatures,
    });

    const shown: ShownGroup[] = FEATURE_GROUPS.map((group) => ({
      id: group.id,
      title: getText(group.titleKey),
      // A listed flag the backend did not return (e.g. its plugin is not installed) is left out.
      // If that is a main feature, its sub-features that were returned are shown as plain rows.
      rows: group.rows.flatMap((row) => {
        const subFeatures = (row.subFeatures ?? []).filter((sub) => returned.has(sub.feature)).map((sub) => toShown(sub));
        return returned.has(row.feature) ? [toShown(row, subFeatures)] : subFeatures;
      }),
    })).filter((group) => group.rows.length > 0);

    const others = features
      .filter((f) => !listed.has(f.feature))
      .map((f) => ({ feature: f.feature, name: getFeatureLabel(f), subFeatures: [] }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (others.length > 0) {
      shown.push({ id: "other", title: getText(i18nKeys.FEATURE__GROUP_OTHER), rows: others });
    }
    return shown;
  }, [features, getText, getFeatureLabel, i18nKeys]);

  // Main feature -> its shown sub-features, and sub-feature -> its main feature.
  const { subFeaturesOf, mainFeatureOf } = useMemo(() => {
    const subs: Record<string, string[]> = {};
    const main: Record<string, string> = {};
    groups.forEach((group) =>
      group.rows.forEach((row) => {
        if (row.subFeatures.length === 0) return;
        subs[row.feature] = row.subFeatures.map((sub) => sub.feature);
        row.subFeatures.forEach((sub) => (main[sub.feature] = row.feature));
      })
    );
    return { subFeaturesOf: subs, mainFeatureOf: main };
  }, [groups]);

  // Main features whose sub-features are hidden. All are expanded at first.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggleCollapsed = useCallback((feature: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(feature)) next.delete(feature);
      else next.add(feature);
      return next;
    });
  }, []);

  const changed = useMemo(() => Object.keys(draft).filter((key) => draft[key] !== saved[key]), [draft, saved]);
  const hasChanges = changed.length > 0;

  // Toggle rules for main and sub-features. They only act on a click: saved
  // values are shown as they are, even where a sub-feature is on and its main
  // feature is off.
  const handleToggle = useCallback(
    (feature: string, isEnabled: boolean) => {
      const subFeatures = subFeaturesOf[feature] ?? [];
      const mainFeature = mainFeatureOf[feature];
      setDraft((current) => {
        const next = { ...current, [feature]: isEnabled };
        // A main feature takes all its sub-features with it, on or off.
        subFeatures.forEach((sub) => (next[sub] = isEnabled));
        // A sub-feature can't work without its main feature, so turning it on turns that on too.
        if (isEnabled && mainFeature) next[mainFeature] = true;
        return next;
      });
      // Show the sub-features that were just turned on.
      if (isEnabled && subFeatures.length > 0) {
        setCollapsed((current) => {
          if (!current.has(feature)) return current;
          const next = new Set(current);
          next.delete(feature);
          return next;
        });
      }
    },
    [subFeaturesOf, mainFeatureOf]
  );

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

  const renderRow = (row: ShownRow, expandButton?: React.ReactNode) => (
    <div className="feature__row" data-testid={`feature-row-${row.feature}`}>
      <div className="feature__text">
        <div className="feature__title">
          <span className="feature__name">{row.name}</span>
          {expandButton}
        </div>
        {row.description && <p className="feature__description">{row.description}</p>}
      </div>
      <Switch
        checked={draft[row.feature] ?? false}
        ariaLabel={row.name}
        disabled={saving}
        onChange={(isEnabled) => handleToggle(row.feature, isEnabled)}
      />
    </div>
  );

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
                    {group.rows.map((row) => {
                      const isExpanded = !collapsed.has(row.feature);
                      const subListId = `feature-sub-features-${row.feature}`;
                      return (
                        <li key={row.feature} className="feature__item">
                          {renderRow(
                            row,
                            row.subFeatures.length > 0 && (
                              <button
                                type="button"
                                className="feature__expand"
                                aria-expanded={isExpanded}
                                aria-controls={subListId}
                                aria-label={getText(i18nKeys.FEATURE__SUB_FEATURES_OF, [row.name])}
                                onClick={() => toggleCollapsed(row.feature)}
                              >
                                {isExpanded ? <ExpandLessIcon fontSize="inherit" /> : <ExpandMoreIcon fontSize="inherit" />}
                              </button>
                            )
                          )}
                          {row.subFeatures.length > 0 && (
                            <ul id={subListId} className="feature__sub-list" hidden={!isExpanded}>
                              {row.subFeatures.map((sub) => (
                                <li key={sub.feature} className="feature__item feature__item--sub">
                                  {renderRow(sub)}
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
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
