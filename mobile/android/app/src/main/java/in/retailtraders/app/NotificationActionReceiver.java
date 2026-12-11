package in.retailtraders.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;

public class NotificationActionReceiver extends BroadcastReceiver {

    public static final String ACTION_REPLY = "in.retailtraders.app.ACTION_REPLY";
    public static final String ACTION_MARK_READ = "in.retailtraders.app.ACTION_MARK_READ";
    public static final String KEY_TEXT_REPLY = "key_text_reply";
    public static final String EXTRA_CONVERSATION_ID = "extra_conversation_id";
    public static final String EXTRA_NOTIFICATION_ID = "extra_notification_id";
    public static final String EXTRA_AUTH_TOKEN = "extra_auth_token";
    public static final String EXTRA_SENDER_NAME = "extra_sender_name";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;

        String action = intent.getAction();
        String conversationId = intent.getStringExtra(EXTRA_CONVERSATION_ID);
        int notifId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0);
        String authToken = intent.getStringExtra(EXTRA_AUTH_TOKEN);
        String senderName = intent.getStringExtra(EXTRA_SENDER_NAME);

        if (conversationId == null || conversationId.isEmpty()) return;

        NotificationManager nm =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);

        if (ACTION_MARK_READ.equals(action)) {
            MainActivity.clearConversationMessages(conversationId);
            if (nm != null) {
                nm.cancel(notifId);
            }
            if (authToken != null && !authToken.isEmpty()) {
                Executors.newSingleThreadExecutor().execute(() ->
                        postJson(
                                "https://retailtraders.in/api/v1/messages/conversations/"
                                        + urlEncode(conversationId) + "/read",
                                authToken,
                                "{}"
                        )
                );
            }
        } else if (ACTION_REPLY.equals(action)) {
            Bundle remoteInput = RemoteInput.getResultsFromIntent(intent);
            if (remoteInput == null) return;
            CharSequence replyChars = remoteInput.getCharSequence(KEY_TEXT_REPLY);
            String replyText = replyChars != null ? replyChars.toString().trim() : "";
            if (replyText.isEmpty()) return;

            if (authToken != null && !authToken.isEmpty()) {
                Executors.newSingleThreadExecutor().execute(() -> {
                    try {
                        JSONObject body = new JSONObject();
                        body.put("body", replyText);
                        body.put("message_type", "text");
                        boolean ok = postJson(
                                "https://retailtraders.in/api/v1/messages/conversations/"
                                        + urlEncode(conversationId),
                                authToken,
                                body.toString()
                        );
                        if (nm != null) {
                            MainActivity.clearConversationMessages(conversationId);
                            if (ok) {
                                NotificationCompat.Builder updated = new NotificationCompat.Builder(
                                        context, MainActivity.CHAT_CHANNEL_ID)
                                        .setSmallIcon(R.mipmap.ic_launcher)
                                        .setContentTitle(senderName != null ? senderName : "NetPnL")
                                        .setContentText("You: " + replyText)
                                        .setAutoCancel(true);
                                nm.notify(notifId, updated.build());
                                nm.cancel(notifId);
                            } else {
                                nm.cancel(notifId);
                            }
                        }
                    } catch (Exception ignored) {
                        if (nm != null) nm.cancel(notifId);
                    }
                });
            }
        }
    }

    private static String urlEncode(String val) {
        try {
            return URLEncoder.encode(val, "UTF-8");
        } catch (Exception e) {
            return val;
        }
    }

    private static boolean postJson(String urlStr, String bearerToken, String jsonBody) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Authorization", "Bearer " + bearerToken);

            byte[] out = jsonBody.getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(out);
            }
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
