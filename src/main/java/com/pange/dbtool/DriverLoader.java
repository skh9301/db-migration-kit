package com.pange.dbtool;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.File;
import java.net.URL;
import java.net.URLClassLoader;
import java.sql.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.logging.Logger;

/**
 * JDBC 연결을 만들어요.
 * Tibero처럼 Maven에 없는 드라이버는 drivers 폴더의 jar를 실행 중에 읽어서 등록해요.
 */
@Component
public class DriverLoader {

    private final File driverDir;

    public DriverLoader(@Value("${dbtool.driver-dir:drivers}") String driverDir) {
        this.driverDir = new File(driverDir);
    }

    public Connection connect(ConnInfo c) throws SQLException {
        return connect(c, true);
    }

    /** readOnly=false 는 대상 DB에 테이블을 만들거나 데이터를 넣을 때만 써요 */
    public Connection connect(ConnInfo c, boolean readOnly) throws SQLException {
        ensureDriver(c.type());
        Properties p = new Properties();
        p.setProperty("user", c.user());
        p.setProperty("password", c.password() == null ? "" : c.password());
        DriverManager.setLoginTimeout(8);
        Connection conn = DriverManager.getConnection(c.url(), p);
        conn.setReadOnly(readOnly);
        return conn;
    }

    private synchronized void ensureDriver(DbType type) throws SQLException {
        try {
            Class.forName(type.driverClass);
            return;
        } catch (ClassNotFoundException ignored) {
            // drivers 폴더에서 찾아요
        }
        File[] jars = driverDir.listFiles((d, n) -> n.toLowerCase().endsWith(".jar"));
        if (jars == null || jars.length == 0) {
            throw new SQLException(type.label + " JDBC 드라이버가 없어요. " + driverDir.getAbsolutePath()
                    + " 폴더에 드라이버 jar(예: tibero7-jdbc.jar)를 넣고 다시 시도하세요.");
        }
        try {
            List<URL> urls = new ArrayList<>();
            for (File j : jars) urls.add(j.toURI().toURL());
            URLClassLoader cl = new URLClassLoader(urls.toArray(URL[]::new), getClass().getClassLoader());
            Driver d = (Driver) Class.forName(type.driverClass, true, cl).getDeclaredConstructor().newInstance();
            DriverManager.registerDriver(new Shim(d));
        } catch (Exception e) {
            throw new SQLException(type.label + " 드라이버를 불러오지 못했어요: " + e.getMessage(), e);
        }
    }

    /** DriverManager는 다른 ClassLoader의 드라이버를 무시해서, 감싸서 등록해요. */
    private record Shim(Driver d) implements Driver {
        public Connection connect(String url, Properties info) throws SQLException { return d.connect(url, info); }
        public boolean acceptsURL(String url) throws SQLException { return d.acceptsURL(url); }
        public DriverPropertyInfo[] getPropertyInfo(String url, Properties info) throws SQLException { return d.getPropertyInfo(url, info); }
        public int getMajorVersion() { return d.getMajorVersion(); }
        public int getMinorVersion() { return d.getMinorVersion(); }
        public boolean jdbcCompliant() { return d.jdbcCompliant(); }
        public Logger getParentLogger() throws SQLFeatureNotSupportedException { return d.getParentLogger(); }
    }
}
