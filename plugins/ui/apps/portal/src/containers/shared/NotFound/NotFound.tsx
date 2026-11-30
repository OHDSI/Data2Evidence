import React, { FC, useCallback } from "react";
import TravelExploreIcon from "@mui/icons-material/TravelExplore";
import { Button, EmptyState, Logo } from "ui-react";
import { useTranslation } from "../../../contexts";
import { HOMEPAGE_URL } from "../../../utils";
import "./NotFound.scss";

/**
 * The "Page not found" page (#2261). It has its own header with only the logo,
 * so it stands outside the researcher, system admin and ETL layouts.
 *
 * The homepage is a separate app (Atlas3), so both ways back are full-page
 * navigations rather than router links.
 */
export const NotFound: FC = () => {
  const { getText, i18nKeys } = useTranslation();

  const goHome = useCallback(() => {
    window.location.assign(HOMEPAGE_URL);
  }, []);

  return (
    <div className="not-found" data-testid="not-found">
      <header className="not-found__header">
        <a className="not-found__logo" href={HOMEPAGE_URL}>
          <Logo height={20} />
        </a>
      </header>
      <main className="not-found__content">
        <EmptyState
          icon={<TravelExploreIcon />}
          title={getText(i18nKeys.NOT_FOUND__TITLE)}
          description={getText(i18nKeys.NOT_FOUND__DESCRIPTION)}
          action={
            <Button variant="secondary" onClick={goHome} data-testid="not-found-home">
              {getText(i18nKeys.NOT_FOUND__RETURN_HOME)}
            </Button>
          }
        />
      </main>
    </div>
  );
};

export default NotFound;
