/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type User = {
  id?: string;
  created_datetime?: string;
  updated_datetime?: string | null;
  email: string;
  azure_user_id: string;
  has_completed_onboarding?: boolean;
  /** The name from the sign-in. */
  name?: string | null;
  /** How the judge wants their name shown on hearing documents; null until they set it. */
  preferred_name?: string | null;
};
