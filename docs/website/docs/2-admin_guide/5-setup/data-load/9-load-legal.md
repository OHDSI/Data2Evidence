# Legal Documentation

## Setting up legal documentation via UI

- Open the Admin Portal at `/d2e/portal/systemadmin/setup`.
- Click **Setup**
- Click the **Platform content & legal texts** - **Configure** button.

> **The expected display is:**
>
> ![OverviewDescriptionSetup](../../images/adminportal-setup/PlatformContentLegalTexts.png)

This page lets you configure the platform's header image, overview text and legal documents. The following sections are available:

- **Header image** - Upload a custom banner image (PNG or JPEG, max 1MB, recommended 320 x 214 px) shown on the overview page. Use **Upload image** to set one, or **Restore default** to revert to the built-in illustration. A live preview is shown above the buttons.
- **Overview description** - The introductory text displayed on the overview/landing page.
- **Data quality description** - Text describing the data quality of the platform.
- **Terms of use** - Your terms of use document.
- **Privacy policy** - Your privacy policy document.
- **Imprint** - Your imprint / legal notice.
- **Disclaimer** - The disclaimer shown to logged-in users: either the Atlas License Agreement or your own text.

Steps:

- Enter the text for each section in the respective editor using markdown format.
- For the **Data quality description**, **Terms of use**, **Privacy policy** and **Imprint** sections, check the respective **Display** checkbox for that page to be displayed in the Account page.
- Under **Disclaimer**, choose the source:
  - **Use ATLAS License Agreement (default)** shows the standard Atlas licence terms, including SNOMED CT and other vocabulary licences, when users open Atlas.
  - **Use custom disclaimer** replaces the content of the Atlas License Agreement with your own text. Enter it in the editor that appears. Atlas still shows the **License Agreement** dialog, with your text as its content. Users can **Accept** it, or **Reject** it to sign out. The D2E portal shows the same text. Acceptance lasts for the current tab session and is shared between them. If the text is blank, Atlas uses its own license settings.
- **Display disclaimer when logged in** turns the selected disclaimer on or off. Before you clear it with the Atlas source, check that your organisation is allowed to hide the Atlas licence terms, for example because it holds its own SNOMED CT licence.
- Once you make a change, a footer appears at the bottom of the page. Click **Save** to apply your changes, or **Discard changes** to revert them.
- Go to the **Account** page

> **The expected display is:**
>
> ![Account](../../images/portal/AtlasAccountPage.png)
