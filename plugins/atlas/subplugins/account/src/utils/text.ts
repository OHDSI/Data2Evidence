import { reactive } from 'vue'

const en = {
  myAccount: 'My account',
  account: 'Account',
  accountDetails: 'Account details',
  legalTexts: 'Legal texts',
  name: 'Name',
  email: 'Email',
  password: 'Password',
  changePassword: 'Change password',
  deleteAccount: 'Delete account',
  legal: {
    'terms-of-use': {
      label: 'Terms of use',
      empty: 'Terms of Service documents will appear here once configured',
    },
    'privacy-policy': {
      label: 'Privacy policy',
      empty: 'Privacy policy documents will appear here once configured',
    },
    imprint: {
      label: 'Imprint',
      empty: 'Imprint documents will appear here once configured',
    },
  },
  passwordDialog: {
    oldPassword: 'Old password',
    newPassword: 'New password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    generate: 'Generate',
    cancel: 'Cancel',
    submit: 'Change password',
    rules: {
      length: (min: number) => `At least ${min} characters`,
      letter: 'At least one letter',
      number: 'At least one number',
      special: 'At least one special character (! @ # $ % & *)',
    },
    updated: 'Your password has been updated successfully',
    failed: 'Unable to update password. Please try again.',
  },
  deleteDialog: {
    title: 'Delete your account?',
    confirm:
      "Are you sure you want to delete your account? This action can't be undone. You'll lose access to your account and all of its data.",
    cancel: 'Cancel',
    submit: 'Yes, delete',
    failed: 'Unable to delete your account. Please try again.',
  },
  portals: {
    atlas: 'Go to researcher portal',
    admin: 'Go to admin portal',
    etl: 'Go to ETL portal',
  },
  loadError: 'Unable to load your account details.',
}

export type Text = typeof en

// Add a locale by adding its messages here. Unknown locales fall back to English.
const MESSAGES: Record<string, Text> = { en }

export const TEXT: Text = reactive({ ...en })

export function messagesFor(locale?: string): Text {
  const code = (locale ?? '').toLowerCase()
  return MESSAGES[code] ?? MESSAGES[code.split('-')[0]] ?? en
}

export function setLocale(locale?: string) {
  Object.assign(TEXT, messagesFor(locale))
}
