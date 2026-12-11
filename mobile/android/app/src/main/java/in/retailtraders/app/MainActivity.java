package in.retailtraders.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.google.firebase.messaging.FirebaseMessaging;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

public class MainActivity extends BridgeActivity {

    public static final String CHAT_CHANNEL_ID = "netpnl_chat_messages";
    public static final String SOCIAL_CHANNEL_ID = "netpnl_social_alerts";
    private static final int REQ_POST_NOTIFICATIONS = 1001;

    private static final class StackedMsg {
        final String sender;
        final String text;
        final long timestamp;

        StackedMsg(String sender, String text, long timestamp) {
            this.sender = sender;
            this.text = text;
            this.timestamp = timestamp;
        }
    }

    private static final ConcurrentHashMap<String, List<StackedMsg>> CHAT_NOTIF_STACK =
            new ConcurrentHashMap<>();

    public static void clearConversationMessages(String conversationId) {
        if (conversationId != null && !conversationId.isEmpty()) {
            CHAT_NOTIF_STACK.remove(conversationId);
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep WebView safely below the Android status bar & resize above IME keyboard
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setStatusBarColor(Color.parseColor("#0B1F44"));
        getWindow().setNavigationBarColor(Color.parseColor("#0B1F44"));
        WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        View rootView = findViewById(android.R.id.content);
        if (rootView != null) {
            rootView.setBackgroundColor(Color.parseColor("#0B1F44"));
            ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsetsCompat.CONSUMED;
            });
        }

        createNotificationChannels(this);
        requestNotificationPermissionIfNeeded();
        refreshAndStoreFcmToken();

        // Handle hardware back button inside in-app JS navigation & WebView history
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){ return window.__netpnlHandleAndroidBack ? window.__netpnlHandleAndroidBack() : false; })()",
                        value -> {
                            if ("true".equals(value)) {
                                return;
                            }
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                setEnabled(false);
                                getOnBackPressedDispatcher().onBackPressed();
                                setEnabled(true);
                            }
                        }
                );
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.resumeTimers();
            webView.evaluateJavascript("window.dispatchEvent(new Event('netpnl-app-resume'))", null);
        }
    }

    @Override
    public void onPause() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.evaluateJavascript("window.dispatchEvent(new Event('netpnl-app-pause'))", null);
        }
        sendOfflinePresence();
        super.onPause();
    }

    private void sendOfflinePresence() {
        try {
            SharedPreferences prefs = getSharedPreferences(
                    NetPnlFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE);
            String authToken = prefs.getString(NetPnlFirebaseMessagingService.KEY_AUTH_TOKEN, "");
            if (authToken == null || authToken.isEmpty()) return;
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    URL url = new URL("https://retailtraders.in/api/v1/presence/offline");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(4000);
                    conn.setReadTimeout(4000);
                    conn.setRequestProperty("Authorization", "Bearer " + authToken);
                    conn.setFixedLengthStreamingMode(0);
                    conn.setDoOutput(true);
                    conn.getResponseCode();
                } catch (Exception ignored) {
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }).start();
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new NetPnlNotificationBridge(), "NetPnLAndroid");
            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    if (uri != null && handleExternalScheme(uri)) {
                        return true;
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }
    }

    private void refreshAndStoreFcmToken() {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful()) return;
                String fcmToken = task.getResult();
                if (fcmToken == null || fcmToken.isEmpty()) return;
                SharedPreferences prefs = getSharedPreferences(
                        NetPnlFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(NetPnlFirebaseMessagingService.KEY_FCM_TOKEN, fcmToken).apply();
                String authToken = prefs.getString(NetPnlFirebaseMessagingService.KEY_AUTH_TOKEN, "");
                if (authToken != null && !authToken.isEmpty()) {
                    NetPnlFirebaseMessagingService.registerTokenWithBackend(authToken, fcmToken);
                }
            });
        } catch (Exception ignored) {
        }
    }

    public static void createNotificationChannels(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm == null) return;

            NotificationChannel chatChannel = new NotificationChannel(
                    CHAT_CHANNEL_ID,
                    "Trader Chat Messages",
                    NotificationManager.IMPORTANCE_HIGH
            );
            chatChannel.setDescription("WhatsApp-style real-time trader DMs and group messages");
            chatChannel.enableVibration(true);
            chatChannel.enableLights(true);
            chatChannel.setLightColor(Color.parseColor("#1D63ED"));
            chatChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(chatChannel);

            NotificationChannel socialChannel = new NotificationChannel(
                    SOCIAL_CHANNEL_ID,
                    "Followers & P&L Activity",
                    NotificationManager.IMPORTANCE_HIGH
            );
            socialChannel.setDescription("New followers, comments, reactions, and @mentions");
            socialChannel.enableVibration(true);
            socialChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(socialChannel);
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    private class NetPnlNotificationBridge {
        @JavascriptInterface
        public void syncAuthToken(String authToken) {
            SharedPreferences prefs = getSharedPreferences(
                    NetPnlFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(
                    NetPnlFirebaseMessagingService.KEY_AUTH_TOKEN,
                    authToken != null ? authToken : ""
            ).apply();
            if (authToken != null && !authToken.isEmpty()) {
                String fcmToken = prefs.getString(NetPnlFirebaseMessagingService.KEY_FCM_TOKEN, "");
                if (fcmToken != null && !fcmToken.isEmpty()) {
                    NetPnlFirebaseMessagingService.registerTokenWithBackend(authToken, fcmToken);
                } else {
                    refreshAndStoreFcmToken();
                }
            }
        }

        @JavascriptInterface
        public void showChatNotification(String title, String body, String conversationId, String authToken) {
            runOnUiThread(() -> postWhatsAppChatNotification(
                    MainActivity.this, title, body, conversationId, authToken));
        }

        @JavascriptInterface
        public void showSocialNotification(String notifKey, String title, String body) {
            runOnUiThread(() -> postSocialNotification(
                    MainActivity.this, notifKey, title, body));
        }

        @JavascriptInterface
        public void clearChatNotification(String conversationId) {
            clearConversationMessages(conversationId);
            if (conversationId != null && !conversationId.isEmpty()) {
                int notifId = Math.abs(conversationId.hashCode());
                if (notifId == 0) notifId = 101;
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(notifId);
            }
        }
    }

    private static boolean hasNotificationPermission(Context context) {
        return Build.VERSION.SDK_INT < 33
                || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    private static PendingIntent createLaunchPendingIntent(Context context, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, requestCode, intent, flags);
    }

    public static void postWhatsAppChatNotification(
            Context context,
            String senderName,
            String messageText,
            String conversationId,
            String authToken
    ) {
        if (!hasNotificationPermission(context)) return;

        String safeSender = (senderName != null && !senderName.isEmpty()) ? senderName : "Trader";
        String safeBody = (messageText != null && !messageText.isEmpty()) ? messageText : "New message";
        String safeConvId = (conversationId != null && !conversationId.isEmpty())
                ? conversationId
                : ("conv_" + safeSender);

        int notifId = Math.abs(safeConvId.hashCode());
        if (notifId == 0) notifId = 101;

        Person me = new Person.Builder().setName("You").build();
        NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(me);

        List<StackedMsg> list = CHAT_NOTIF_STACK.computeIfAbsent(safeConvId, k -> new ArrayList<>());
        synchronized (list) {
            list.add(new StackedMsg(safeSender, safeBody, System.currentTimeMillis()));
            if (list.size() > 6) {
                list.remove(0);
            }
            for (StackedMsg item : list) {
                Person p = new Person.Builder().setName(item.sender).build();
                style.addMessage(item.text, item.timestamp, p);
            }
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHAT_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setStyle(style)
                .setColor(Color.parseColor("#1D63ED"))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(createLaunchPendingIntent(context, notifId));

        if (conversationId != null && !conversationId.isEmpty()
                && authToken != null && !authToken.isEmpty()) {
            int mutableFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                mutableFlags |= PendingIntent.FLAG_MUTABLE;
            }
            int immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                immutableFlags |= PendingIntent.FLAG_IMMUTABLE;
            }

            RemoteInput remoteInput = new RemoteInput.Builder(NotificationActionReceiver.KEY_TEXT_REPLY)
                    .setLabel("Reply to " + safeSender)
                    .build();
            Intent replyIntent = new Intent(context, NotificationActionReceiver.class);
            replyIntent.setAction(NotificationActionReceiver.ACTION_REPLY);
            replyIntent.putExtra(NotificationActionReceiver.EXTRA_CONVERSATION_ID, safeConvId);
            replyIntent.putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notifId);
            replyIntent.putExtra(NotificationActionReceiver.EXTRA_AUTH_TOKEN, authToken);
            replyIntent.putExtra(NotificationActionReceiver.EXTRA_SENDER_NAME, safeSender);
            PendingIntent replyPending = PendingIntent.getBroadcast(
                    context, notifId * 10 + 1, replyIntent, mutableFlags);
            NotificationCompat.Action replyAction = new NotificationCompat.Action.Builder(
                    R.mipmap.ic_launcher, "Reply", replyPending)
                    .addRemoteInput(remoteInput)
                    .setAllowGeneratedReplies(true)
                    .build();
            builder.addAction(replyAction);

            Intent readIntent = new Intent(context, NotificationActionReceiver.class);
            readIntent.setAction(NotificationActionReceiver.ACTION_MARK_READ);
            readIntent.putExtra(NotificationActionReceiver.EXTRA_CONVERSATION_ID, safeConvId);
            readIntent.putExtra(NotificationActionReceiver.EXTRA_NOTIFICATION_ID, notifId);
            readIntent.putExtra(NotificationActionReceiver.EXTRA_AUTH_TOKEN, authToken);
            PendingIntent readPending = PendingIntent.getBroadcast(
                    context, notifId * 10 + 2, readIntent, immutableFlags);
            NotificationCompat.Action readAction = new NotificationCompat.Action.Builder(
                    R.mipmap.ic_launcher, "Mark as read", readPending)
                    .build();
            builder.addAction(readAction);
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }
    }

    public static void postSocialNotification(Context context, String notifKey, String title, String body) {
        if (!hasNotificationPermission(context)) return;

        int notifId = notifKey != null ? Math.abs(notifKey.hashCode()) : (int) (System.currentTimeMillis() & 0x7fffffff);
        if (notifId == 0) notifId = 202;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, SOCIAL_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title != null && !title.isEmpty() ? title : "NetPnL")
                .setContentText(body != null ? body : "New activity")
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : "New activity"))
                .setColor(Color.parseColor("#1D63ED"))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_SOCIAL)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(createLaunchPendingIntent(context, notifId));

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }
    }

    private boolean handleExternalScheme(Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null) return false;
        String lower = scheme.toLowerCase();

        if (lower.equals("upi")
                || lower.equals("tez")
                || lower.equals("phonepe")
                || lower.equals("paytmmp")
                || lower.equals("bhim")
                || lower.equals("mailto")
                || lower.equals("tel")) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                startActivity(intent);
            } catch (Exception e) {
                Toast.makeText(this, "No compatible app found to open this link.", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
        return false;
    }
}
