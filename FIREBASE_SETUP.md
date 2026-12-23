# BD Films Admin — Firebase setup

## 1. Register the Admin Website as a Firebase Web app
1. Open Firebase Console → project **bd-films-2c3f8** → Project settings.
2. In **Your apps**, choose **Add app** → Web (</>).
3. Register the app as **BD Films Admin**. Hosting is not required here.
4. Copy the Web app configuration into `firebase-config.js`:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `appId`
5. Do not use the Android `mobilesdk_app_id` as the Web `appId`.

## 2. Authentication
- In Authentication → Sign-in method, enable Email/Password.
- Create the administrator user in Authentication → Users.
- In Firestore, create `admins/{AUTH_UID}` with `enabled: true` (Boolean).
- The UID must be the exact UID shown for that Authentication user.
- The website checks this document after sign-in. Users without an enabled admin record are signed out.

## 3. Firestore
Publish the existing `firestore.rules` from the Android repository. The rules must allow:
- Admins to read/write `content` and `app_config`.
- Public app clients to read only published content/configuration.
- Clients cannot create or edit `admins` records.

The Admin Website uses this schema:
- `content/{contentId}` — one movie, series, or anime.
- `content/{contentId}/seasons/{seasonNumber}`
- `content/{contentId}/seasons/{seasonNumber}/episodes/{episodeId}`
- `app_config/notices` — `{ isPublished: true, notices: [...] }`
- `app_config/update` — `{ isPublished: true, latestVersionCode, latestVersionName, title, changelog, updateUrl, isForceUpdate, isEnabled }`

## 4. Images and APK hosting
Firebase Storage is deliberately not used (Spark plan). Upload posters and banners to an external image host and paste the HTTPS image URL. Host APK files externally and paste the HTTPS download URL.

## 5. Before going live
- Add the deployed website domain to Authentication → Settings → Authorized domains.
- Use HTTPS hosting (for example Netlify).
- Never put a Firebase Admin SDK service-account key in this website.
- Keep Firestore rules restrictive. Do not make the `admins` collection publicly readable.
