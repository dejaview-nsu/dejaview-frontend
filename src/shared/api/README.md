# API-клиент

Все запросы к backend DejaView идут через этот слой. Контракт — `dejaview-docs/api/openapi.yaml`, типы и zod-схемы из него лежат в `generated/` (команда `pnpm api:generate`, см. общий README).

## Контракт отзывов

`setReviewReaction({ reviewId, reaction, signal })` отправляет `PUT /reviews/{review_id}/reaction` с `reaction: "like" | "dislike"`; `deleteReviewReaction({ reviewId, signal })` отправляет `DELETE` по тому же адресу. Обе операции возвращают 204 без тела. Повторный PUT сохраняет выбранную реакцию, повторный DELETE оставляет её отсутствующей. Чужой отзыв должен существовать, а сессия — действовать: ошибки 401, 403 `REVIEW_REACTION_FORBIDDEN` и 404 `REVIEW_NOT_FOUND` обрабатываются вызывающей моделью. Общая обработка 401 не запускается для отменённого запроса.

Поле `MovieReview.my_reaction` принимает `"like"`, `"dislike"` или `null`. Оно присутствует в публичном списке отзывов при действующей сессии и может отсутствовать в гостевом ответе, собственном отзыве и ответе публикации. Zod сохраняет это поле при разборе ответа. PUT и DELETE не возвращают обновлённую карточку. После подтверждения модель применяет изменение к текущим счётчикам и `my_reaction`; при следующей загрузке списка они заново читаются с сервера.

Сгенерированные файлы используют полный контракт `dejaview-docs` на коммите `d163003fd83dad0437914370caf12b59257ba050`: оценки фильмов, отзывы и реакции. Для воспроизведения этой версии:

```sh
gh api 'repos/dejaview-nsu/dejaview-docs/contents/api/openapi.yaml?ref=d163003fd83dad0437914370caf12b59257ba050' \
  -H 'Accept:application/vnd.github.raw+json' > /tmp/dejaview-reviews-openapi.yaml
python3 - <<'PY'
from pathlib import Path
spec = Path('/tmp/dejaview-reviews-openapi.yaml')
spec.write_text(spec.read_text().replace('^[^^@]*$', r'^[^\u0000]*$'))
PY
OPENAPI_SPEC=/tmp/dejaview-reviews-openapi.yaml pnpm api:generate
```

Замена в исходной спецификации сохраняет запрет U+0000 в полях отзыва: в этой версии YAML символ записан как буквальный `^@`, который ошибочно запрещал бы `^` и `@`. `openapi-ts.config.ts` преобразует Unicode escape в читаемый `\x00` в сгенерированном регулярном выражении. Длина текста дополнительно проверяется в кодовых точках Unicode в `reviews.ts`.

## Как сделать запрос

Запросы оформляются операциями Farfetched, внутри handler вызывается `callApi`:

```ts
import { createQuery } from "@farfetched/core";

import { callApi, zSessionInfo } from "@/shared/api";

const sessionQuery = createQuery({
  name: "session.get",
  handler: () => callApi({ method: "GET", path: "/auth/session", schema: zSessionInfo, onUnauthorized: "guest" }),
});
```

- `path` — путь из контракта без `/api/v1`; адрес собирается из `VITE_API_BASE_URL`.
- `schema` — сгенерированная zod-схема ответа; тип результата выводится из неё. Ответ не по схеме — ошибка `INVALID_RESPONSE`. Для ответа без тела (204) — `zNoContent`.
- Cookie сессии браузер отправляет сам, клиент её не читает.
- Таймаут обычного запроса — 10 с.

Правила:

- **У каждой операции Farfetched уникальный `name`.** Без него в тестах подмены разных операций срабатывают друг за друга.
- **`callApi` вызывается один раз на операцию и синхронно внутри handler, до первого `await`** — иначе Farfetched бросит ошибку. Если нужно два запроса или своя отмена: создайте `AbortController`, один раз вызовите `onAbort(() => controller.abort())` и передавайте `signal` в `sendApiRequest`.
- Без Farfetched — `sendApiRequest` с теми же параметрами.

## Ошибки

Любая ошибка запроса, кроме отмены, — `ApiError`. Экран показывает `error.message` как есть: тексты для пользователя на русском.

| Поле         | Что в нём                                                     |
| ------------ | ------------------------------------------------------------- |
| `status`     | HTTP-статус; `0` — ответа не было (нет сети, таймаут)         |
| `code`       | код из контракта или клиентский (`NETWORK_ERROR`, `TIMEOUT`…) |
| `message`    | текст для пользователя                                        |
| `field`      | поле формы, к которому относится ошибка, или `null`           |
| `retryAfter` | секунды из `Retry-After` или `null`                           |
| `details`    | всё тело ошибки как есть; доп. поля — через `getErrorDetails` |

Если сервер не прислал JSON (нет сети, HTML от nginx), клиент сам строит ошибку с понятным текстом: `NETWORK_ERROR`, `TIMEOUT`, `INTERNAL_ERROR`, `SEARCH_UNAVAILABLE` (для запросов с `isSearch: true`), `SERVICE_UNAVAILABLE`, `RATE_LIMITED`, `INVALID_RESPONSE` и др. Тексты — в `CLIENT_ERRORS` (`errors.ts`).

Проверки: `isSessionError`, `isSearchUnavailableError`, `isRateLimitError` (429, кроме блокировки входа), `isLoginLockedError`, `isNetworkError`, `isTimeoutError`, `isAbortError` (отмена — не `ApiError`, как ошибку не показывать).

Дополнительные поля ответа:

```ts
import { getErrorDetails, zAuthLoginError } from "@/shared/api";

const captchaRequired = getErrorDetails(error, zAuthLoginError)?.captcha_required ?? false;
```

## 401

- **Действия пользователя** (по умолчанию `onUnauthorized: "login"`): клиент делает пользователя гостем. На публичной странице открывается окно входа поверх текущего экрана, на защищённой — `/login?redirect=<текущая страница>`; после входа сценарий продолжается. Экран 401 не обрабатывает.
- **`GET /auth/session` и `POST /auth/logout`** (`onUnauthorized: "guest"`): только статус гостя, вход не открывается. `POST /auth/login` также использует эту политику: его ошибку обрабатывает модель формы без общего перенаправления, в том числе после отмены запроса.

Файловый поиск сохраняет прерванное действие при `SESSION_REQUIRED` или `SESSION_EXPIRED`. После успешного входа и возвращения на главную поиск автоматически повторяется с тем же файлом и режимом. Отмена или замена файла снимает ожидающий повтор. После перезагрузки страницы отложенное действие не сохраняется.

## Поиск по файлу

`POST /search/image` и `POST /search/video`. Режимы, пути и таймауты — в `search/modes.ts`.

Это публичные endpoints application server из `dejaview-docs/api/openapi.yaml`, с префиксом `/api/v1`. Оба принимают `multipart/form-data` с одним полем `file`; заголовок `Content-Type` с boundary выставляет браузер. Ответ — `{ results: MovieSearchResult[] }`, пустой массив означает отсутствие результата. Прямых вызовов внутренних ML-endpoints `/v1/search/*` из SPA нет. Таймауты клиента учитывают загрузку и ожидание публичного API; сроки внутренних вызовов backend → ML не являются таймаутами браузерного запроса.

```ts
import { invoke } from "@withease/factories";

import { createFileSearchFactory } from "@/shared/api";

export const $$videoSearch = invoke(createFileSearchFactory, { mode: "video" });
```

| Вход / выход           | Что это                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `inputs.started(file)` | начать поиск; сбрасывает прошлый результат, отменяет идущий поиск                  |
| `inputs.cancelled()`   | отменить на любом этапе; вне поиска ничего не делает                               |
| `outputs.$stage`       | `idle` → `uploading` → `processing` → `done` / `failed`                            |
| `outputs.$progress`    | процент загрузки 0–100; `null` — размер неизвестен, нужен неопределённый индикатор |
| `outputs.$results`     | найденные фильмы или `null`                                                        |
| `outputs.$isEmpty`     | ничего не найдено — это не ошибка                                                  |
| `outputs.$error`       | `ApiError` после `failed`                                                          |

- `uploading` — файл отправляется (индикатор загрузки), `processing` — файл отправлен, сервер ищет (индикатор обработки).
- Отмена и 401 возвращают модель в `idle` без ошибки.
- `outputs.sessionLost` сообщает об актуальном запросе с 401 до перехода на вход; feature использует его для сохранения ожидающего повтора. Запоздалый 401 отменённого запроса игнорируется.
- **При уходе со страницы поиска экран вызывает `cancelled`**, иначе загрузка продолжится в фоне:

```ts
sample({ clock: route.closed, target: $$videoSearch.inputs.cancelled });
```

Без Effector — `searchByFile({ mode, file, signal, onUploadProgress, onUploadComplete })`: прогресс — доля от 0 до 1 или `null`, отмена — `controller.abort()` (промис отклоняется с `AbortError`).

**Новый режим загрузки (аудио):** запись в `FILE_SEARCH_MODES` (путь, таймауты, текст `FILE_TOO_LARGE`) и сценарии в заглушках — модель и `searchByFile` работают без изменений. **Текстовый поиск** — `searchByText({ query, signal })`, `POST /search/text` с JSON `{ query }`, без этапа загрузки. Доступен гостю; по контракту 401 здесь нет, поэтому запрос идёт с `onUnauthorized: "guest"` и не открывает вход. Ответ проверяется схемой без ограничения длины `results`: модель `search-by-description` сама берёт первые 10 фильмов. Перед отправкой модель обрезает пробелы по краям по свойству Unicode `White_Space` и считает длину в кодовых точках, как backend.

## Сессия

Модель `$$session` из `@/entities/session`:

- `inputs.signedIn({ login, password })` — вход; повторный вызов, пока вход идёт, игнорируется;
- `inputs.signInCancelled()` — отменить вход и последующую проверку сессии; запоздалые ответы отменённых операций игнорируются;
- `outputs.$isSigningIn` — вход или последующая проверка сессии идут, блокировать кнопку;
- `outputs.$loginError` — ошибка последней попытки входа (`ApiError` или `null`); сбрасывается при новой попытке и при уходе с `/login`; `captcha_required` — `getLoginErrorDetails(error)`.
- `inputs.signedOut()` — выход без подтверждения через `POST /auth/logout`. Успех и HTTP 401 очищают пользователя и открывают главную без query-параметров; в шапке появляются «Войти» и «Зарегистрироваться». Медиа-режимы снова требуют входа.
- `outputs.$isSigningOut` — запрос выхода идёт, меню пользователя заблокировано. Повторный выход, вход и проверка сессии в это время игнорируются. Уже запущенные вход и проверка сессии отменяются, их запоздалые ответы не меняют состояние.
- При остальных ошибках выхода текущая страница и сессия сохраняются, сообщение показывается в уведомлении. Выход можно повторить. Cookie сессии удаляет backend, JavaScript не имеет к ней доступа.
- `inputs.signOutRequested({ errors })` — тот же выход с выбором места для ошибки: `"notification"` — уведомлением, как `signedOut()`; `"caller"` — без уведомления, вызывающая модель получает ошибку из `outputs.signOutFailed` (так работает окно «Выход из профиля»).
- `inputs.passwordSet()` — после задания пароля в профиле отмечает у пользователя `has_password: true` без повторного запроса сессии.

Форма на `/login` и окно входа используют общий виджет `login-form`. Логин проверяется по сгенерированной схеме `zAuthLogin`, пароль — только на непустоту. При серверной ошибке очищается пароль, логин сохраняется. Неподтверждённый email позволяет запросить новое письмо. После закрытия формы её данные сбрасываются, вход и отправка повторного письма отменяются.

`inputs.loginPressed()` открывает окно на текущей публичной странице, `outputs.$isLoginDialogOpened` и `outputs.$loginDialogPath` описывают его состояние. `inputs.loginDialogDismissed()` закрывает окно без продолжения ожидающего действия. После успешного входа окно закрывается автоматически; поиск выбирает ожидающий медиа-режим или повторяет прерванную операцию. Прямой адрес `/login` остаётся отдельной страницей, а безопасный внутренний `redirect` сохраняет возврат с защищённых страниц. После ответа с `captcha_required: true`, `AUTH_CAPTCHA_REQUIRED` или `AUTH_CAPTCHA_INVALID` форма показывает Yandex SmartCaptcha. Кнопка входа становится доступна после получения токена. Каждая отправка расходует токен в поле `captcha_token`. При истечении срока токена проверку нужно пройти снова. Ссылка «Забыли пароль?» под полем «Пароль» ведёт на `/forgot-password`; в окне входа переход закрывает окно.

Проверка формата логина (`validateLogin`, `normalizeLogin`) общая для формы входа и запроса восстановления пароля и находится в `@/entities/session`.

Под кнопкой «Войти» и на регистрации стоят кнопки «Продолжить с Google», «Продолжить с Яндекс» и «Продолжить с VK» из `features/oidc-sign-in`. Это ссылки на `GET /api/v1/auth/oidc/{provider}/start`, браузер переходит по ним сам. Перед переходом в `sessionStorage` сохраняются страница возврата и форма, с которой начат вход: `login` или `register`. Для окна входа страница возврата — та, где окно открыто, для `/login` — её `redirect`. Backend адрес возврата не принимает.

Контракт `createOidcStartFactory({ origin, $blocked })`, оба параметра необязательны, по умолчанию `origin: "register"`:

- `inputs`: `providerChosen(provider)`, `reset()`;
- `outputs`: `$pending` (браузер уходит к провайдеру), `$disabled` (`$pending` или `$blocked`);
- `__`: `saveReturnPathFx`, `saveOriginFx` — только для тестов.

После первого нажатия повторные нажатия игнорируются, на форме входа блокируется и кнопка «Войти». Пока идёт вход по паролю, кнопки провайдеров неактивны. Блокировку снимают закрытие формы и возврат на страницу кнопкой «Назад» из кэша браузера (`pageshow` с `persisted`). Нажатие с Ctrl, Shift, Alt или Cmd открывает провайдера в новой вкладке и текущую форму не блокирует.

При `result=error` и истёкшем незавершённом входе (410 `AUTH_OIDC_EXPIRED`) `/auth/oidc` показывает уведомление «Не удалось выполнить вход через {провайдер}…» и возвращает на форму, с которой начат вход. Вход с формы входа ведёт на `/login?redirect=<страница возврата>`, без `redirect` для главной. Если форма не сохранена, открывается `/register`.

## Восстановление пароля

- `POST /auth/password-reset/request` с `{ login }` — фича `request-password-reset`. Любой 202 показывает одинаковый экран «Проверь почту», существование учётной записи не раскрывается. Ответ 400 с `field: login` подсвечивает поле клиентским текстом; сеть, таймаут, 429, 5xx и ответ не по контракту — «Произошла ошибка. Попробуйте позже» над формой. Повторный запрос доступен через 60 с: раньше backend письмо не отправит.
- `POST /auth/password-reset/check` с `{ token }` и `POST /auth/password-reset/complete` с `{ token, new_password }` — фича `reset-password`. 410 на любом шаге — экран «Срок действия ссылки истёк». `AUTH_PASSWORD_SAME_AS_CURRENT` — «Новый пароль должен отличаться от текущего» над формой; прочие ошибки — общий текст. Тексты сервера не показываются.
- Ответ `complete` — `SessionInfo`, cookie сессии ставит backend. Страница передаёт его в `$$session.inputs.sessionCreated`, показывает уведомление «Пароль успешно изменён» и открывает главную.
- Обе операции отменяются при уходе со страницы, проверка ссылки — также при получении нового токена; запоздалые ответы отменённых операций игнорируются.

Правила нового пароля — `@/shared/lib/password`, чек-лист — `PasswordChecklist` из `@/shared/ui`. Длина считается в кодовых точках Unicode, как на backend. Спецсимвол — любой символ, кроме букв, цифр и пробельных; это строже backend, который считает спецсимволом и кириллицу с пробелом, поэтому клиент не отправит пароль, который backend отклонит.

## Заглушки

Отвечают вместо backend, чтобы делать экраны до его готовности. Подменяют только отправку запроса, поэтому ошибки, 401 и отмена работают так же, как с настоящим сервером.

Включение — `VITE_API_MOCKS=true` в `.env.development.local` (см. общий README). Для production оставляйте эту настройку выключенной; при явном включении моки попадут в сборку.

- Вход принимает любые данные и сохраняется после перезагрузки страницы.
- Поиск по файлу без входа отвечает 401; после входа — загрузка с прогрессом, обработка 3 с (изображение и аудио) или 5 с (видео) и ответ по выбранному сценарию. Поиск по описанию работает и для гостя: обработка 3 с, затем JSON-ответ с пятью фильмами без этапа загрузки.
- Запрос, для которого нет заглушки, — 404 `MOCK_NOT_FOUND` и предупреждение в консоли.

### Сценарии

Для проверки экранов можно задать `VITE_MOCK_SEARCH_SCENARIO=empty` или `VITE_MOCK_SEARCH_SCENARIO=SEARCH_UNAVAILABLE` в `.env.development.local` и перезапустить сервер. Эта настройка имеет приоритет над localStorage и применяется только при включённых моках.

Если настройка не задана, сценарий выбирается в консоли браузера и действует со следующего запроса, перезагрузка не нужна:

```js
localStorage.setItem("dejaview:mocks:search", "FILE_TOO_LARGE"); // выбрать сценарий поиска
localStorage.removeItem("dejaview:mocks:search"); // вернуть по умолчанию

localStorage.setItem("dejaview:mocks:login", "INVALID_CREDENTIALS"); // выбрать сценарий входа
localStorage.removeItem("dejaview:mocks:login"); // вернуть успешный вход

localStorage.removeItem("dejaview:mocks:session"); // выйти без кнопки
```

| Сценарий поиска                                                                             | Что вернёт                                                                                       |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `found` (по умолчанию)                                                                      | пять фильмов для текста; «Начало» для видео, «Матрица» для изображения, «Интерстеллар» для аудио |
| `empty`                                                                                     | `results: []` — ничего не найдено                                                                |
| `FILE_REQUIRED`, `TOO_MANY_FILES`, `UNSUPPORTED_FORMAT`, `FILE_TOO_LARGE`, `FILE_CORRUPTED` | ошибка файла с текстом своего режима                                                             |
| `AUDIO_TOO_LONG`                                                                            | аудио длиннее 10 секунд (только для аудио)                                                       |
| `VIDEO_TOO_LONG`                                                                            | видео длиннее 30 секунд (только для видео)                                                       |
| `SEARCH_UNAVAILABLE`, `SERVER_BUSY`, `NGINX_502`                                            | поиск недоступен                                                                                 |
| `SESSION_EXPIRED`, `SESSION_REQUIRED`                                                       | 401: пользователь становится гостем и уходит на вход                                             |
| `RATE_LIMITED`                                                                              | слишком много запросов                                                                           |
| `INTERNAL_ERROR`                                                                            | ошибка сервера                                                                                   |
| `NETWORK_ERROR`, `TIMEOUT`                                                                  | нет сети, сервер не ответил                                                                      |

| Сценарий входа        | Что вернёт                               |
| --------------------- | ---------------------------------------- |
| без сценария          | успешный вход                            |
| `INVALID_CREDENTIALS` | неверные имя пользователя или пароль     |
| `CAPTCHA_REQUIRED`    | нужна CAPTCHA (`captcha_required: true`) |
| `EMAIL_NOT_CONFIRMED` | email не подтверждён                     |
| `LOGIN_LOCKED`        | вход заблокирован, `retryAfter` = 840 с  |

Тексты и HTTP-статусы — как в контракте. Неизвестное имя сценария — предупреждение в консоли и поведение по умолчанию.

Для текстового поиска тот же ключ `dejaview:mocks:search` поддерживает `found`, `many` (12 фильмов), `empty`, `QUERY_EMPTY`, `QUERY_TOO_SHORT`, `QUERY_TOO_LONG`, `QUERY_NOT_ALLOWED`, `SEARCH_UNAVAILABLE`, `SERVER_BUSY`, `NGINX_502`, `RATE_LIMITED`, `INTERNAL_ERROR`, `NETWORK_ERROR`, `TIMEOUT`. Мок также проверяет фактическую длину запроса. По умолчанию возвращает фиксированный список из пяти фильмов, независимо от введённого описания. Сценарии ошибок файла и сессии к текстовому режиму не применяются.

### Списки фильмов

Заглушки поддерживают контракт списков из [PR #15 документации](https://github.com/dejaview-nsu/dejaview-docs/pull/15): `GET /users/me/movies/{movie_id}`, `GET /users/me/lists/{list_type}` и идемпотентные `PUT`/`DELETE /users/me/lists/{list_type}/{movie_id}`. Типы списков — `want_to_watch` и `watched`; фильм может находиться в обоих независимо. Чтение и изменение требуют входа.

При обычном входе введённый логин определяет отдельного mock-пользователя. Его списки сохраняются в localStorage после выхода и перезагрузки, а повторное добавление не меняет порядок. В режиме моков разные логины, включая email и имя пользователя, считаются разными аккаунтами. Явные успешные сценарии авторизации продолжают входить как `movie_fan_42`.

Список профиля поддерживает поиск по части русского названия, сортировку и страницы по 24 фильма. Оценки пока равны `null`, поэтому `best` и `worst` возвращают фильмы от новых добавлений к старым. Для API доступны все фильмы mock-поиска и `/movies/1000001`; неизвестный фильм нельзя добавить.

Сценарии задаются ключом `dejaview:mocks:list-scenario` и действуют со следующего запроса:

| Сценарий           | Что вернёт                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| без сценария       | успешные ответы; списки нового логина пусты                                                                                                                                          |
| `demo`             | если у пользователя ещё нет сохранённых списков, заполняет «Хочу посмотреть» (13 фильмов) и «Просмотрено» (4 фильма); у фильмов появляется `average_rating`, кроме `/movies/1000001` |
| `error`            | HTTP 500 на любой запрос списков                                                                                                                                                     |
| `RATE_LIMITED`     | HTTP 429 на любой запрос списков                                                                                                                                                     |
| `INVALID_RESPONSE` | HTTP 200 с телом не по контракту                                                                                                                                                     |
| `NETWORK_ERROR`    | нет сети                                                                                                                                                                             |
| `TIMEOUT`          | таймаут                                                                                                                                                                              |
| `SESSION_EXPIRED`  | HTTP 401 с завершением mock-сессии                                                                                                                                                   |

Сценарии с префиксом `remove_` действуют только на `DELETE`, чтение и добавление работают:

| Сценарий                   | Что вернёт                         |
| -------------------------- | ---------------------------------- |
| `remove_error`             | HTTP 500 `INTERNAL_ERROR`          |
| `remove_rate_limited`      | HTTP 429 `RATE_LIMITED`            |
| `remove_invalid_parameter` | HTTP 400 `INVALID_PARAMETER`       |
| `remove_not_found`         | HTTP 404 `MOVIE_NOT_FOUND`         |
| `remove_invalid_response`  | HTTP 418 с HTML вместо JSON        |
| `remove_network_error`     | нет сети                           |
| `remove_timeout`           | таймаут                            |
| `remove_session_expired`   | HTTP 401 с завершением mock-сессии |

Удаление ключа возвращает успешные ответы. Ошибки и отмена запроса не меняют списки.

### Профиль

`GET /users/me` возвращает профиль из контракта: имя введённого логина, `birth_year: 2001`, `registered_at: 2026-09-14T09:00:00Z`. `watched_count` равен числу фильмов в сохранённом списке «Просмотрено», поэтому меняется после добавления или удаления. Без входа — 401 `SESSION_REQUIRED`.

Сценарий задаётся ключом `dejaview:mocks:profile`:

| Сценарий               | Что вернёт                                                                  |
| ---------------------- | --------------------------------------------------------------------------- |
| `found` (по умолчанию) | оценок нет, `average_rating: 0`, число опубликованных отзывов               |
| `rated`                | 38 оценок, средняя 7,8, 12 начальных отзывов с последующим учётом изменений |
| `error`                | HTTP 500                                                                    |
| `RATE_LIMITED`         | HTTP 429                                                                    |
| `INVALID_RESPONSE`     | HTTP 200 без `registered_at` и статистики                                   |
| `NETWORK_ERROR`        | нет сети                                                                    |
| `TIMEOUT`              | таймаут                                                                     |
| `SESSION_EXPIRED`      | HTTP 401 с завершением mock-сессии                                          |

Данные пользователя в `GET /auth/session` задаются отдельными ключами:

| Ключ                                  | Значение   | Что меняет                                                           |
| ------------------------------------- | ---------- | -------------------------------------------------------------------- |
| `dejaview:mocks:session-passwordless` | `"true"`   | `has_password: false`; после задания пароля в профиле ключ удаляется |
| `dejaview:mocks:session-avatar`       | адрес фото | `avatar_url`; без ключа — `null`                                     |

```js
localStorage.setItem("dejaview:mocks:list-scenario", "demo"); // заполненные списки
localStorage.setItem("dejaview:mocks:list-scenario", "remove_error"); // ошибка удаления
localStorage.setItem("dejaview:mocks:profile", "rated"); // статистика с оценками
localStorage.removeItem("dejaview:mocks:profile"); // профиль по умолчанию
localStorage.setItem("dejaview:mocks:session-passwordless", "true"); // учётная запись без пароля
localStorage.setItem("dejaview:mocks:session-avatar", "https://picsum.photos/320"); // фото профиля
localStorage.setItem("dejaview:mocks:auth", "password_change_current_invalid"); // ошибка смены пароля
localStorage.setItem("dejaview:mocks:auth", "logout_server_error"); // ошибка выхода
```

Смена пароля и выход проверяются сценариями ключа `dejaview:mocks:auth` (`password_change_*`, `logout_*`) — см. таблицу ниже.

### Удаление профиля

`DELETE /users/me` не принимает тело. После 204 клиент завершает сессию и открывает главную без дополнительного `POST /auth/logout`. 401 требует нового входа; 429, 5xx и ошибки транспорта сохраняют окно подтверждения для повтора. Модель отменяет запрос при закрытии страницы, смене вкладки или сессии и игнорирует поздние ответы, включая 401. Если сервер уже выполнил удаление, отмена сетевого запроса не восстанавливает профиль.

Заглушка удаляет личные списки, закрывает mock-сессию и сохраняет запрет входа под удалённым логином. Отзывы остаются с `username: null`, оценки сохраняются в общей статистике фильма. Моки не моделируют несколько серверных сессий, OIDC-привязки и фоновое удаление файлов; эти сценарии требуют настоящего backend.

Сценарий задаётся ключом `dejaview:mocks:delete-profile`:

| Значение                         | Результат                                 |
| -------------------------------- | ----------------------------------------- |
| `success` или отсутствующий ключ | 204, удаление профиля                     |
| `slow`                           | успех с задержкой не менее 3 секунд       |
| `error`                          | 500, профиль сохраняется                  |
| `RATE_LIMITED`                   | 429, профиль сохраняется                  |
| `NETWORK_ERROR`, `TIMEOUT`       | ошибка сети или таймаут без удаления      |
| `SESSION_EXPIRED`                | 401 и завершение mock-сессии без удаления |

Для следующего демо используйте новый логин. Факт удаления хранится в `dejaview:mocks:deleted-profiles:<encoded-login>`; он сохраняется после перезагрузки. Снятие только ключа сценария возвращает успешные ответы, но не восстанавливает удалённого пользователя.

### Сценарии регистрации, входа и OIDC

Сценарий задаётся ключом localStorage `dejaview:mocks:auth` или переменной `VITE_MOCK_AUTH_SCENARIO` в `.env.development.local`. Если заданы оба, действует localStorage. Ошибки чтения localStorage перехватываются: тогда значение хранится в памяти вкладки, а переменная продолжает работать.

```js
localStorage.setItem("dejaview:mocks:auth", "register_email_taken"); // один сценарий
localStorage.setItem("dejaview:mocks:auth", "confirm_expired,resend_too_early"); // по сценарию на несколько эндпоинтов
localStorage.removeItem("dejaview:mocks:auth"); // вернуть поведение по умолчанию
```

Префикс имени определяет эндпоинт. Эндпоинт без своего сценария работает по умолчанию: регистрация, повторная отправка, подтверждение, OIDC и восстановление пароля отвечают успехом, а сессия, вход и выход используют сохранённый вход из `dejaview:mocks:session` и старый ключ `dejaview:mocks:login`. Неизвестное имя с префиксом эндпоинта — 404 `MOCK_NOT_FOUND` и предупреждение в консоли. Успешные `confirm_ok`, `login_ok` и `oidc_complete_ok` сохраняют вход; `logout_ok`, `logout_session_expired` и `password_change_session_expired` его удаляют. Без сценария `PUT /users/me/password` требует вход и `current_password` у учётной записи с паролем, затем отвечает 204.

| Сценарий                                   | Эндпоинт                         | Ответ                                                                 |
| ------------------------------------------ | -------------------------------- | --------------------------------------------------------------------- |
| `register_ok` (по умолчанию)               | `POST /auth/register`            | 201, `resend_after: 60`                                               |
| `register_username_taken`                  | `POST /auth/register`            | 409 `AUTH_USERNAME_TAKEN`, `field: username`                          |
| `register_email_taken`                     | `POST /auth/register`            | 409 `AUTH_EMAIL_TAKEN`, `field: email`                                |
| `register_birth_year_invalid`              | `POST /auth/register`            | 400 `AUTH_BIRTH_YEAR_INVALID`, `field: birth_year`                    |
| `register_validation_error`                | `POST /auth/register`            | 400 `AUTH_VALIDATION_ERROR`, `field: email`                           |
| `register_rate_limited`                    | `POST /auth/register`            | 429 `RATE_LIMITED`                                                    |
| `register_server_error`                    | `POST /auth/register`            | 500 `INTERNAL_ERROR`                                                  |
| `resend_ok` (по умолчанию)                 | `POST /auth/resend-confirmation` | 202, `resend_after: 60`                                               |
| `resend_too_early`                         | `POST /auth/resend-confirmation` | 202, `resend_after: 42`                                               |
| `resend_validation_error`                  | `POST /auth/resend-confirmation` | 400 `AUTH_VALIDATION_ERROR`, `field: login`                           |
| `confirm_ok` (по умолчанию)                | `POST /auth/confirm-email`       | 200, `SessionInfo` пользователя `movie_fan_42`                        |
| `confirm_expired`                          | `POST /auth/confirm-email`       | 410 `AUTH_CONFIRMATION_LINK_EXPIRED`                                  |
| `session_guest`                            | `GET /auth/session`              | 401 `SESSION_REQUIRED`                                                |
| `session_user`                             | `GET /auth/session`              | 200, `SessionInfo`                                                    |
| `login_ok`                                 | `POST /auth/login`               | 200, `SessionInfo`                                                    |
| `login_invalid_email`                      | `POST /auth/login`               | 400 `AUTH_INVALID_CREDENTIALS`; текст про email или имя по виду login |
| `login_captcha_required`                   | `POST /auth/login`               | 403 `AUTH_CAPTCHA_REQUIRED`, `captcha_required: true`                 |
| `login_captcha_invalid`                    | `POST /auth/login`               | 403 `AUTH_CAPTCHA_INVALID`, `captcha_required: true`                  |
| `login_email_not_confirmed`                | `POST /auth/login`               | 403 `AUTH_EMAIL_NOT_CONFIRMED`                                        |
| `login_blocked`                            | `POST /auth/login`               | 403 `AUTH_ACCOUNT_BLOCKED`                                            |
| `login_locked`                             | `POST /auth/login`               | 429 `AUTH_LOGIN_LOCKED`, `Retry-After: 781` (14 минут)                |
| `login_rate_limited`                       | `POST /auth/login`               | 429 `RATE_LIMITED`                                                    |
| `logout_ok`                                | `POST /auth/logout`              | 204                                                                   |
| `logout_session_expired`                   | `POST /auth/logout`              | 401 `SESSION_EXPIRED`                                                 |
| `logout_rate_limited`                      | `POST /auth/logout`              | 429 `RATE_LIMITED`                                                    |
| `logout_server_error`                      | `POST /auth/logout`              | 500 `INTERNAL_ERROR`                                                  |
| `logout_network_error`                     | `POST /auth/logout`              | нет сети                                                              |
| `logout_timeout`                           | `POST /auth/logout`              | таймаут                                                               |
| `logout_invalid_response`                  | `POST /auth/logout`              | 418 с HTML вместо JSON                                                |
| `password_change_ok`                       | `PUT /users/me/password`         | 204                                                                   |
| `password_change_current_required`         | `PUT /users/me/password`         | 400 `AUTH_VALIDATION_ERROR`, `field: current_password`                |
| `password_change_current_invalid`          | `PUT /users/me/password`         | 400 `AUTH_CURRENT_PASSWORD_INVALID`                                   |
| `password_change_same_as_current`          | `PUT /users/me/password`         | 400 `AUTH_PASSWORD_SAME_AS_CURRENT`                                   |
| `password_change_validation_error`         | `PUT /users/me/password`         | 400 `AUTH_VALIDATION_ERROR`, `field: new_password`                    |
| `password_change_session_expired`          | `PUT /users/me/password`         | 401 `SESSION_EXPIRED`                                                 |
| `password_change_rate_limited`             | `PUT /users/me/password`         | 429 `RATE_LIMITED`                                                    |
| `password_change_server_error`             | `PUT /users/me/password`         | 500 `INTERNAL_ERROR`                                                  |
| `password_change_network_error`            | `PUT /users/me/password`         | нет сети                                                              |
| `password_change_timeout`                  | `PUT /users/me/password`         | таймаут                                                               |
| `password_change_invalid_response`         | `PUT /users/me/password`         | 418 с HTML вместо JSON                                                |
| `oidc_pending_registration` (по умолчанию) | `GET /auth/oidc/pending`         | 200, `kind: registration`, Google, `ivan_petrov`                      |
| `oidc_pending_link`                        | `GET /auth/oidc/pending`         | 200, `kind: link`, VK, `ivan@example.com`                             |
| `oidc_pending_expired`                     | `GET /auth/oidc/pending`         | 410 `AUTH_OIDC_EXPIRED`                                               |
| `oidc_pending_server_error`                | `GET /auth/oidc/pending`         | 500 `INTERNAL_ERROR`                                                  |
| `oidc_complete_ok` (по умолчанию)          | `POST /auth/oidc/complete`       | 201, `SessionInfo`                                                    |
| `oidc_complete_username_taken`             | `POST /auth/oidc/complete`       | 409 `AUTH_USERNAME_TAKEN`, `field: username`                          |
| `oidc_complete_email_taken`                | `POST /auth/oidc/complete`       | 409 `AUTH_EMAIL_TAKEN`, `field: null`                                 |
| `oidc_complete_validation_error`           | `POST /auth/oidc/complete`       | 400 `AUTH_VALIDATION_ERROR`, `field: username`                        |
| `oidc_complete_expired`                    | `POST /auth/oidc/complete`       | 410 `AUTH_OIDC_EXPIRED`                                               |

### Сценарии восстановления пароля

Задаются тем же ключом `dejaview:mocks:auth` или переменной `VITE_MOCK_AUTH_SCENARIO`. Без сценария все три эндпоинта отвечают успехом. Сценарии разных эндпоинтов можно объединить через запятую: `password_check_ok,password_complete_same_as_current`.

| Сценарий                              | Эндпоинт                             | Ответ                                                      |
| ------------------------------------- | ------------------------------------ | ---------------------------------------------------------- |
| `password_request_ok` (по умолчанию)  | `POST /auth/password-reset/request`  | 202 без тела, для любого `login`                           |
| `password_request_validation_error`   | `POST /auth/password-reset/request`  | 400 `AUTH_VALIDATION_ERROR`, `field: login`                |
| `password_request_rate_limited`       | `POST /auth/password-reset/request`  | 429 `RATE_LIMITED`                                         |
| `password_request_server_error`       | `POST /auth/password-reset/request`  | 500 `INTERNAL_ERROR`                                       |
| `password_request_network_error`      | `POST /auth/password-reset/request`  | нет сети                                                   |
| `password_check_ok` (по умолчанию)    | `POST /auth/password-reset/check`    | 204, ссылка действительна                                  |
| `password_check_expired`              | `POST /auth/password-reset/check`    | 410 `AUTH_RESET_LINK_EXPIRED`                              |
| `password_check_server_error`         | `POST /auth/password-reset/check`    | 500 `INTERNAL_ERROR`                                       |
| `password_check_network_error`        | `POST /auth/password-reset/check`    | нет сети                                                   |
| `password_complete_ok` (по умолчанию) | `POST /auth/password-reset/complete` | 200, `SessionInfo`; вход сохраняется                       |
| `password_complete_same_as_current`   | `POST /auth/password-reset/complete` | 400 `AUTH_PASSWORD_SAME_AS_CURRENT`, `field: new_password` |
| `password_complete_expired`           | `POST /auth/password-reset/complete` | 410 `AUTH_RESET_LINK_EXPIRED`                              |
| `password_complete_server_error`      | `POST /auth/password-reset/complete` | 500 `INTERNAL_ERROR`                                       |
| `password_complete_network_error`     | `POST /auth/password-reset/complete` | нет сети                                                   |

Страница `/reset-password` в режиме моков открывается с любым непустым токеном: `/reset-password?token=demo`. Без токена сразу показывается экран «Срок действия ссылки истёк».

Страницу `/auth/oidc` в режиме моков можно открыть напрямую: `/auth/oidc?provider=google&result=registration_required`. Значения `result`: `success`, `registration_required`, `link_required`, `account_blocked`, `error`.

В режиме моков backend нет: dev-сервер отвечает на адрес начала входа страницей приложения, и открывается «Страница не найдена». Чтобы проверить возврат на форму входа, нажмите кнопку провайдера на `/login` или в окне входа, затем в той же вкладке откройте `/auth/oidc?provider=google&result=error`. Без нажатия кнопки ошибка ведёт на `/register`.

## Отзывы

`createMovieReview`, `updateMovieReview`, `deleteMovieReview` и `getMyReviews` принимают `AbortSignal`. Модели владельцев отменяют запросы при закрытии экрана. Отменённый запрос с запоздалым ответом 401 также игнорируется общей обработкой истёкшей сессии.

Версии контракта и команда генерации указаны в разделе «Контракт отзывов». Адаптеры в `reviews.ts` проверяют длину текста в кодовых точках Unicode. Схемы чтения карточки фильма и состояния списков принимают ответы серверов до добавления полей оценок: отсутствующие `average_rating` и `user_rating` становятся `null`, а `ratings_count` — `0`. Переданные некорректные значения остаются ошибкой контракта.

При включённых заглушках публикация, изменение и удаление сохраняются в `dejaview:mocks:authored-reviews`. Собственные отзывы и счётчик профиля относятся к текущему mock-логину. Другие пользователи видят эти отзывы на странице фильма. Повторный отзыв на тот же фильм даёт 409, изменение чужого даёт 403. После удаления можно создать новый отзыв. Сценарий `dejaview:mocks:reviews=empty` скрывает начальные примеры, а `error` возвращает ошибку чтения списка и изменения реакции.

Реакции заглушек сохраняются в `dejaview:mocks:review-reactions` как массив `{ reviewId, username, reaction }`. Они разделены по пользователям, учитываются в счётчиках и сортировках, сохраняются после перезагрузки и удаляются вместе с отзывом. Повторная реакция не увеличивает счётчик; реакция на свой отзыв возвращает 403.

## Работа с настоящим backend локально

Cookie сессии работает, только когда API на том же адресе, что и сайт. Поэтому dev-сервер пересылает `/api/v1` на backend — в `.env.development.local`:

```
VITE_API_MOCKS=false
VITE_API_PROXY_TARGET=http://localhost:8080
```

- Если backend проверяет `Origin`, разрешите ему `http://localhost:5173`.
- Для `pnpm start:prod` переменная задаётся в `.env.production.local` (перед этим `pnpm build`); `VITE_API_MOCKS=true` туда не писать — заглушки попадут в сборку.
- Вход проверяйте в Chrome или Firefox: Safari может не принять cookie с `Secure` на `http://localhost`.
