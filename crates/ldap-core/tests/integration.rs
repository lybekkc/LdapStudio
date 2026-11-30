//! Integration tests against a real LDAP server.
//!
//! Skipped unless `LDAP_TEST_HOST` is set. Example with OpenLDAP in Docker:
//!
//! ```sh
//! docker run -d --name ldaptest -p 3890:389 \
//!   -e LDAP_ORGANISATION=Example -e LDAP_DOMAIN=example.org -e LDAP_ADMIN_PASSWORD=admin \
//!   osixia/openldap:1.5.0
//! LDAP_TEST_HOST=localhost LDAP_TEST_PORT=3890 \
//!   LDAP_TEST_BIND_DN=cn=admin,dc=example,dc=org LDAP_TEST_PASSWORD=admin \
//!   LDAP_TEST_BASE_DN=dc=example,dc=org cargo test -p ldap-core --test integration
//! ```

use ldap_core::*;

fn profile() -> Option<ConnectionProfile> {
    let host = std::env::var("LDAP_TEST_HOST").ok()?;
    let env = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.to_string());
    Some(ConnectionProfile {
        name: "integration".into(),
        host,
        port: env("LDAP_TEST_PORT", "389").parse().unwrap(),
        connection_type: ConnectionType::Plain,
        auth: AuthMethod::SimpleBind {
            bind_dn: env("LDAP_TEST_BIND_DN", "cn=admin,dc=example,dc=org"),
            password: env("LDAP_TEST_PASSWORD", "admin"),
        },
        base_dn: Some(env("LDAP_TEST_BASE_DN", "dc=example,dc=org")),
        timeout_secs: 10,
        ..Default::default()
    })
}

macro_rules! require_server {
    () => {
        match profile() {
            Some(p) => p,
            None => {
                eprintln!("LDAP_TEST_HOST not set – skipping");
                return;
            }
        }
    };
}

fn m(op: ModOp, attr: &str, values: &[&str]) -> LdapMod {
    LdapMod { op, attr: attr.into(), values: values.iter().map(|v| v.to_string()).collect() }
}

fn values<'a>(e: &'a LdapEntry, attr: &str) -> Vec<&'a str> {
    e.attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case(attr))
        .map(|a| a.values.iter().map(String::as_str).collect())
        .unwrap_or_default()
}

#[tokio::test]
async fn crud_search_and_schema() {
    let p = require_server!();
    let base = p.base_dn.clone().unwrap();
    let mut c = LdapClient::connect(&p).await.expect("connect");
    c.ping().await.expect("ping");
    assert_eq!(c.server_info.active_base_dn, base);

    let ou_name = format!("it-{}", &uuid::Uuid::new_v4().simple().to_string()[..8]);
    let ou = format!("ou={ou_name},{base}");

    c.add_entry(&NewEntry {
        dn: ou.clone(),
        attributes: vec![
            m(ModOp::Add, "objectClass", &["top", "organizationalUnit"]),
            m(ModOp::Add, "ou", &[&ou_name]),
        ],
    })
    .await
    .expect("add ou");

    let user = format!("cn=Test User,{ou}");
    c.add_entry(&NewEntry {
        dn: user.clone(),
        attributes: vec![
            m(ModOp::Add, "objectClass", &["inetOrgPerson"]),
            m(ModOp::Add, "cn", &["Test User"]),
            m(ModOp::Add, "sn", &["User"]),
            m(ModOp::Add, "description", &["Ærøå – unicode"]),
        ],
    })
    .await
    .expect("add user");

    let e = c.get_entry(&user).await.expect("get");
    assert_eq!(values(&e, "description"), vec!["Ærøå – unicode"]);

    c.modify_entry(&user, vec![m(ModOp::Replace, "mail", &["a@example.org", "b@example.org"])])
        .await
        .expect("modify");
    let e = c.get_entry(&user).await.unwrap();
    assert_eq!(values(&e, "mail").len(), 2);

    // RFC 3062 password modify: explicit password, then bind as the user
    let gen = c.password_modify(Some(&user), None, Some("N3w-pass!")).await.expect("passmod");
    assert!(gen.is_none());
    let mut up = p.clone();
    up.base_dn = Some(base.clone());
    if let AuthMethod::SimpleBind { bind_dn, password } = &mut up.auth {
        *bind_dn = user.clone();
        *password = "N3w-pass!".into();
    }
    LdapClient::connect(&up).await.expect("bind with new password").disconnect().await.ok();
    if c.server_info.supported_extensions.iter().any(|o| o == "1.3.6.1.4.1.4203.1.11.1") {
        let gen = c.password_modify(Some(&user), None, None).await.expect("generated passmod");
        assert!(gen.is_some_and(|g| !g.is_empty()));
    }

    let (children, _) = c.list_children_page(&ou, 100, vec![]).await.expect("children");
    assert_eq!(children.nodes.len(), 1);

    let page = c
        .search_page(&base, "(mail=a@example.org)", "sub", 100, true, None, None, None, None, None)
        .await
        .expect("search");
    assert!(page.entries.iter().any(|e| e.dn.eq_ignore_ascii_case(&user)));
    assert_eq!(page.sorted, None);

    // Non-critical sort control must never fail the search, even if unsupported.
    let sorted = c
        .search_page(&base, "(objectClass=*)", "sub", 100, true, None, None, None, None, Some(("cn", true)))
        .await
        .expect("sorted search");
    assert!(sorted.sorted.is_some());

    let quick = c.quick_search(&base, "(objectClass=*)", &["cn"], 1).await.expect("quick search");
    assert_eq!(quick.len(), 1);
    assert!(!sorted.entries.is_empty());

    c.rename_entry(&user, "cn=Renamed", true, None).await.expect("rename");
    let renamed = format!("cn=Renamed,{ou}");
    assert!(c.get_entry(&user).await.is_err());
    assert!(c.find_entry(&user).await.expect("find after rename").is_none());

    let schema = c.get_schema().await.expect("schema");
    assert!(schema.object_classes.iter().any(|oc| oc.name.eq_ignore_ascii_case("inetOrgPerson")));

    let sub = c.read_subtree(&ou, 100).await.expect("read subtree");
    assert!(sub.iter().any(|e| e.dn.eq_ignore_ascii_case(&renamed)));
    assert!(sub.iter().all(|e| e.attributes.iter().any(|a| a.name == "entryUUID" && a.is_operational)));
    let missing = format!("ou=does-not-exist,{base}");
    assert!(c.read_subtree(&missing, 10).await.expect("missing base").is_empty());
    let root = c.get_entry("").await.expect("rootDSE");
    assert!(root.attributes.iter().any(|a| a.name == "namingContexts"));

    let read = c.read_subtree_user(&ou, 1000).await.expect("read subtree (user attrs)");
    assert!(!read.truncated);
    assert!(read.entries[0].dn.eq_ignore_ascii_case(&ou), "parents first");
    assert!(read.entries.iter().all(|e| e.attributes.iter().all(|a| a.name != "entryUUID")));
    let limited = c.read_subtree_user(&ou, 1).await.expect("limited read");
    assert!(limited.truncated && limited.entries.len() == 1);
    c.ping().await.expect("connection usable after abandoned search");

    let extra = format!("cn=batch,{ou}");
    let res = c.apply_batch(vec![
        BatchOp::Add { entry: NewEntry { dn: extra.clone(), attributes: vec![
            m(ModOp::Add, "objectClass", &["top", "organizationalRole"]),
            m(ModOp::Add, "cn", &["batch"]),
        ] } },
        BatchOp::Modify { dn: format!("cn=missing,{ou}"), mods: vec![m(ModOp::Replace, "description", &["x"])] },
        BatchOp::Modify { dn: extra.clone(), mods: vec![m(ModOp::Replace, "description", &["batched"])] },
        BatchOp::Delete { dn: extra.clone() },
    ]).await;
    assert_eq!(res.iter().map(|r| r.ok).collect::<Vec<_>>(), vec![true, false, true, true]);
    assert!(res[1].error.is_some());

    c.delete_entry(&renamed).await.expect("delete user");
    c.delete_entry(&ou).await.expect("delete ou");
    c.disconnect().await.ok();
}

#[tokio::test]
async fn wrong_password_is_rejected() {
    let mut p = require_server!();
    if let AuthMethod::SimpleBind { password, .. } = &mut p.auth {
        *password = "definitely-wrong".into();
    }
    assert!(LdapClient::connect(&p).await.is_err());
}

/// Connects through an SSH port forward. Needs `LDAP_TEST_SSH_HOST` (+ `_PORT`, `_USER`,
/// `_KEY`) and `LDAP_TEST_SSH_TARGET` = LDAP host:port as seen from the SSH server.
#[tokio::test]
async fn ssh_tunnel_connect() {
    let mut p = require_server!();
    let Ok(ssh_host) = std::env::var("LDAP_TEST_SSH_HOST") else {
        eprintln!("LDAP_TEST_SSH_HOST not set – skipping");
        return;
    };
    let env = |k: &str| std::env::var(k).ok();
    let target = env("LDAP_TEST_SSH_TARGET").unwrap_or_else(|| "localhost:389".into());
    let (th, tp) = target.rsplit_once(':').unwrap();
    p.host = th.into();
    p.port = tp.parse().unwrap();
    p.ssh_tunnel = Some(SshTunnelConfig {
        host: ssh_host,
        port: env("LDAP_TEST_SSH_PORT").map_or(22, |v| v.parse().unwrap()),
        user: env("LDAP_TEST_SSH_USER").unwrap_or_default(),
        identity_file: env("LDAP_TEST_SSH_KEY"),
    });

    let mut c = LdapClient::connect(&p).await.expect("connect via tunnel");
    c.ping().await.unwrap();
    assert!(!c.get_entry(&p.base_dn.clone().unwrap()).await.unwrap().dn.is_empty());
    drop(c);

    // Wrong key → clean error, not a hang.
    p.ssh_tunnel.as_mut().unwrap().identity_file = Some("/nonexistent/key".into());
    p.ssh_tunnel.as_mut().unwrap().user = "nobody".into();
    let err = LdapClient::connect(&p).await.err().expect("must fail");
    assert!(err.to_string().contains("SSH tunnel"), "{err}");
}
