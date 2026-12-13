package com.pange.dbtool;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.web.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

import java.awt.Desktop;
import java.io.File;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.Locale;

@SpringBootApplication
public class DbSchemaToolApplication {

    private static final int DEFAULT_PORT = 18080;

    public static void main(String[] args) {
        // 1) 비어 있는 포트를 찾아요 (18080부터). 다른 프로그램이 쓰고 있어도 안 겹치게.
        int port = findFreePort(DEFAULT_PORT);
        System.setProperty("server.port", String.valueOf(port));
        // 2) Tibero 같은 드라이버 jar를 넣는 drivers 폴더 위치 (exe 옆)
        System.setProperty("dbtool.driver-dir", driverDir().toString());

        SpringApplication app = new SpringApplication(DbSchemaToolApplication.class);
        app.setHeadless(false); // 브라우저 자동 열기에 필요해요
        ConfigurableApplicationContext ctx = app.run(args);

        int actual = ctx instanceof WebServerApplicationContext w ? w.getWebServer().getPort() : port;
        String url = "http://localhost:" + actual;
        System.out.println();
        System.out.println("  ============================================");
        System.out.println("   DB 스키마 도구가 켜졌어요: " + url);
        System.out.println("   이 창을 닫으면 프로그램이 꺼져요.");
        System.out.println("  ============================================");
        System.out.println();
        if (!Arrays.asList(args).contains("--no-browser")) openBrowser(url);
    }

    static int findFreePort(int start) {
        for (int p = start; p < start + 30; p++) {
            try (ServerSocket s = new ServerSocket(p, 0, InetAddress.getByName("127.0.0.1"))) {
                return p;
            } catch (IOException ignored) {
                // 사용 중이면 다음 번호
            }
        }
        return 0; // 0이면 아무 빈 포트나 써요
    }

    /** exe로 실행하면 exe 옆의 drivers, 그 외에는 실행한 폴더의 drivers */
    static Path driverDir() {
        String appPath = System.getProperty("jpackage.app-path"); // jpackage로 만든 exe가 넣어주는 값
        Path dir = appPath != null ? Paths.get(appPath).toAbsolutePath().getParent().resolve("drivers")
                : Paths.get("drivers").toAbsolutePath();
        File f = dir.toFile();
        if (!f.exists()) f.mkdirs();
        return dir;
    }

    static void openBrowser(String url) {
        try {
            if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                Desktop.getDesktop().browse(URI.create(url));
                return;
            }
            if (System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win")) {
                new ProcessBuilder("rundll32", "url.dll,FileProtocolHandler", url).start();
            }
        } catch (Exception e) {
            System.out.println("  브라우저를 자동으로 못 열었어요. 직접 " + url + " 을 여세요.");
        }
    }
}
