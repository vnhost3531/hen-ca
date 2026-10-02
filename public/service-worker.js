// Hẹn Ca web push service worker.
// App bundle: __APP_BUILD_ID__
// Registered from the app (scope = hosting root) so iOS home-screen installs
// receive event/chat notifications even when the PWA is closed.

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const oldCaches = await caches.keys();
    await Promise.all(oldCaches.map(cacheName => caches.delete(cacheName)));
    await self.clients.claim();
  })());
});

const THREAD_DB_NAME = 'hen-ca-notification-threads';
const THREAD_STORE = 'threads';
const THREAD_MESSAGE_LIMIT = 10;
const THREAD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function chatThreadKey(data) {
  if (data.type === 'direct-message' && typeof data.chatId === 'string') return `direct:${data.chatId}`;
  if (data.type === 'project-message' && typeof data.projectId === 'string') return `project:${data.projectId}`;
  return null;
}

function openThreadDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(THREAD_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(THREAD_STORE)) request.result.createObjectStore(THREAD_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function appendThreadMessage(threadKey, messageId, text) {
  if (!text) return [];
  try {
    const database = await openThreadDatabase();
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(THREAD_STORE, 'readwrite');
      const store = transaction.objectStore(THREAD_STORE);
      const request = store.get(threadKey);
      let messages = [];
      request.onsuccess = () => {
        const now = Date.now();
        const previous = Array.isArray(request.result?.messages) ? request.result.messages : [];
        messages = previous.filter(item => item && typeof item.text === 'string'
          && typeof item.createdAt === 'number' && now - item.createdAt < THREAD_MAX_AGE_MS);
        if (!messageId || !messages.some(item => item.id === messageId)) {
          messages.push({id: messageId || `${now}-${Math.random()}`, text, createdAt: now});
        }
        messages = messages.slice(-THREAD_MESSAGE_LIMIT);
        store.put({messages}, threadKey);
      };
      transaction.oncomplete = () => {
        database.close();
        resolve(messages.map(item => item.text));
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    });
  } catch {
    return [text];
  }
}

async function clearThreadMessages(threadKey) {
  if (!threadKey) return;
  try {
    const database = await openThreadDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(THREAD_STORE, 'readwrite');
      transaction.objectStore(THREAD_STORE).delete(threadKey);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  } catch {}
  try {
    const notifications = await self.registration.getNotifications({tag: `chat-${threadKey}`});
    notifications.forEach(notification => notification.close());
  } catch {}
}

async function latestThreadMessageId(threadKey) {
  try {
    const database = await openThreadDatabase();
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(THREAD_STORE, 'readonly');
      const request = transaction.objectStore(THREAD_STORE).get(threadKey);
      let latestId = null;
      request.onsuccess = () => {
        const messages = request.result?.messages;
        if (Array.isArray(messages) && messages.length) latestId = messages[messages.length - 1].id ?? null;
      };
      transaction.oncomplete = () => {
        database.close();
        resolve(latestId);
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    });
  } catch {
    return null;
  }
}

function notificationMessageLine(notification, data) {
  const body = String(notification.body ?? '').trim();
  if (!body) return '';
  if (data.type === 'project-message') {
    const sender = String(notification.title ?? '').trim();
    return sender ? `${sender}: ${body}` : body;
  }
  return body;
}

async function focusOrOpen(data) {
  const isChatMessage = data.type === 'direct-message' || data.type === 'project-message';
  const chatUrl = data.type === 'direct-message' && typeof data.senderId === 'string'
    ? `/chat/direct/${encodeURIComponent(data.senderId)}?name=${encodeURIComponent(String(data.senderName ?? ''))}`
    : data.type === 'project-message' && data.projectId === '_common'
      ? '/chat/group'
      : data.type === 'project-message' && typeof data.projectId === 'string'
        ? `/projects/${encodeURIComponent(data.projectId)}/chat`
        : data.projectId && data.projectId !== '_common'
          ? `/projects/${encodeURIComponent(String(data.projectId))}`
          : data.projectId
            ? '/schedule'
            : '/';

  const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  for (const client of all) {
    if (!('focus' in client)) continue;
    if (!isChatMessage) {
      await client.focus();
      return;
    }
    try {
      const navigated = await client.navigate(new URL(chatUrl, self.location.origin).href);
      if (navigated) {
        await navigated.focus();
        return;
      }
    } catch {}
    client.postMessage({type: 'open-chat-notification', href: chatUrl});
    await client.focus();
    return;
  }
  await self.clients.openWindow(chatUrl);
}

function soundFor(data) {
  if (data.type === 'direct-message' || data.type === 'project-message') return null;
  return '/sounds/custom_sound.wav';
}

async function showPushNotification(notification, data) {
  const title = notification.title ?? 'Hẹn Ca';
  const threadKey = chatThreadKey(data);
  const notificationData = threadKey && typeof data.notificationId !== 'string'
    ? {...data, notificationId: `web-${Date.now()}-${Math.random()}`}
    : data;
  const body = String(notification.body ?? '');
  const threadLine = notificationMessageLine(notification, data);
  const threadMessages = threadKey
    ? await appendThreadMessage(threadKey, notificationData.notificationId, threadLine)
    : [];
  const options = {
    body: threadKey && threadMessages.length ? threadMessages.join('\n') : body,
    data: notificationData,
    tag: data.eventId ? `event-${data.eventId}` : threadKey ? `chat-${threadKey}` : undefined,
    renotify: Boolean(data.eventId || threadKey),
    requireInteraction: Boolean(data.kind === 'event-reminder' || data.kind === 'event-created'),
    badge: '/icon-192.png',
    icon: '/icon-192.png',
    timestamp: Date.now(),
  };
  const sound = soundFor(data);
  if (sound) options.sound = sound;
  await self.registration.showNotification(title, options);
}

self.addEventListener('message', event => {
  const message = event.data;
  if (message?.type === 'clear-chat-notification' && typeof message.threadKey === 'string') {
    event.waitUntil(clearThreadMessages(message.threadKey));
    return;
  }
  if (message?.type !== 'show-chat-notification') return;
  event.waitUntil(showPushNotification(message.notification ?? {}, message.data ?? {}));
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }

  const notification = payload.notification ?? payload;
  const data = notification.data ?? payload.data ?? {};
  event.waitUntil(showPushNotification(notification, data));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data ?? {};
  event.waitUntil((async () => {
    await focusOrOpen(data);
    await clearThreadMessages(chatThreadKey(data));
  })());
});

self.addEventListener('notificationclose', event => {
  const data = event.notification.data ?? {};
  const threadKey = chatThreadKey(data);
  if (!threadKey) return;
  event.waitUntil((async () => {
    const latestId = await latestThreadMessageId(threadKey);
    if (!data.notificationId || data.notificationId === latestId) await clearThreadMessages(threadKey);
  })());
});
