package in.retailtraders.app;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.Executors;

public class NetPnlFirebaseMessagingService extends FirebaseMessagingService {

    public static final String PREFS_NAME = "netpnl_fcm_prefs";
    public static final String KEY_AUTH_TOKEN = "auth_token";
    public static final String KEY_FCM_TOKEN = "fcm_token";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_FCM_TOKEN, token).apply();
        String authToken = prefs.getString(KEY_AUTH_TOKEN, "");
        if (authToken != null && !authToken.isEmpty()) {
            registerTokenWithBackend(authToken, token);
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        MainActivity.createNotificationChannels(this);

        String type = data.get("type");
        if ("chat".equals(type)) {
            String senderName = data.get("sender_name");
            String body = data.get("body");
            String conversationId = data.get("conversation_id");
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String authToken = prefs.getString(KEY_AUTH_TOKEN, "");
            MainActivity.postWhatsAppChatNotification(
                    this,
                    senderName,
                    body,
                    conversationId,
                    authToken
            );
        } else if ("social".equals(type)) {
            String notifId = data.get("notif_id");
            String title = data.get("title");
            String body = data.get("body");
            MainActivity.postSocialNotification(this, notifId, title, body);
        }
    }

    public static void registerTokenWithBackend(String authToken, String fcmToken) {
        if (authToken == null || authToken.isEmpty() || fcmToken == null || fcmToken.isEmpty()) {
            return;
        }
        Executors.newSingleThreadExecutor().execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://retailtraders.in/api/v1/social/device-tokens");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("Authorization", "Bearer " + authToken);

                JSONObject payload = new JSONObject();
                payload.put("fcm_token", fcmToken);
                payload.put("platform", "android");
                byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                conn.getResponseCode();
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }
}
