//! SSH local port forwarding via the system OpenSSH client (`ssh -N -L`).
//!
//! OpenSSH ships with macOS, Linux and Windows 10+, so no SSH stack is bundled.
//! Authentication relies on keys / ssh-agent / `~/.ssh/config` (BatchMode=yes):
//! the app never handles SSH passwords.

use std::net::{Ipv4Addr, SocketAddr, TcpListener};
use std::process::Stdio;
use std::time::{Duration, Instant};

use tokio::io::AsyncReadExt;
use tokio::process::{Child, Command};

use crate::types::{LdapError, SshTunnelConfig};

/// Running tunnel; the `ssh` process is killed when this is dropped.
#[derive(Debug)]
pub struct SshTunnel {
    child: Child,
    pub local_port: u16,
}

impl Drop for SshTunnel {
    fn drop(&mut self) {
        let _ = self.child.start_kill();
    }
}

fn free_local_port() -> Result<u16, LdapError> {
    let l = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|e| LdapError::Connection(format!("SSH tunnel: no free local port: {e}")))?;
    Ok(l.local_addr().map_err(|e| LdapError::Connection(e.to_string()))?.port())
}

/// Build the `ssh` argument list (exposed for testing).
pub fn ssh_args(cfg: &SshTunnelConfig, local_port: u16, target_host: &str, target_port: u16, timeout_secs: u64) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "-N".into(), "-T".into(),
        "-o".into(), "BatchMode=yes".into(),
        "-o".into(), "ExitOnForwardFailure=yes".into(),
        "-o".into(), "StrictHostKeyChecking=accept-new".into(),
        "-o".into(), "ServerAliveInterval=30".into(),
        "-o".into(), format!("ConnectTimeout={}", timeout_secs.max(1)),
        "-p".into(), cfg.port.to_string(),
    ];
    if let Some(id) = cfg.identity_file.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        args.push("-i".into());
        args.push(id.into());
    }
    // IPv6 literal targets need brackets in the -L spec.
    let target = if target_host.contains(':') { format!("[{target_host}]") } else { target_host.to_string() };
    args.push("-L".into());
    args.push(format!("127.0.0.1:{local_port}:{target}:{target_port}"));
    let user = cfg.user.trim();
    args.push(if user.is_empty() { cfg.host.trim().to_string() } else { format!("{user}@{}", cfg.host.trim()) });
    args
}

impl SshTunnel {
    /// Start `ssh` and wait until the forwarded port accepts connections.
    pub async fn open(cfg: &SshTunnelConfig, target_host: &str, target_port: u16, timeout_secs: u64) -> Result<Self, LdapError> {
        if cfg.host.trim().is_empty() {
            return Err(LdapError::Connection("SSH tunnel: host is empty".into()));
        }
        let local_port = free_local_port()?;
        let args = ssh_args(cfg, local_port, target_host, target_port, timeout_secs);
        tracing::info!("Opening SSH tunnel: ssh {}", args.join(" "));

        let mut cmd = Command::new("ssh");
        cmd.args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let child = cmd.spawn().map_err(|e| LdapError::Connection(format!(
            "SSH tunnel: could not start 'ssh' ({e}). Install OpenSSH and make sure it is on PATH."
        )))?;
        let mut tunnel = SshTunnel { child, local_port };

        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, local_port));
        let deadline = Instant::now() + Duration::from_secs(timeout_secs.max(5) + 5);
        loop {
            if let Some(status) = tunnel.child.try_wait().map_err(|e| LdapError::Connection(e.to_string()))? {
                let mut err = String::new();
                if let Some(mut s) = tunnel.child.stderr.take() {
                    let _ = s.read_to_string(&mut err).await;
                }
                let err = err.trim();
                return Err(LdapError::Connection(format!(
                    "SSH tunnel failed ({status}){}{}", if err.is_empty() { "" } else { ": " }, err
                )));
            }
            if tokio::net::TcpStream::connect(addr).await.is_ok() {
                return Ok(tunnel);
            }
            if Instant::now() > deadline {
                return Err(LdapError::Connection("SSH tunnel: timed out waiting for port forward".into()));
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_args() {
        let cfg = SshTunnelConfig { host: "jump.example.org".into(), port: 2222, user: "ops".into(), identity_file: Some("/k".into()) };
        let a = ssh_args(&cfg, 40000, "ldap.internal", 636, 10);
        assert!(a.windows(2).any(|w| w == ["-p", "2222"]));
        assert!(a.windows(2).any(|w| w == ["-i", "/k"]));
        assert!(a.contains(&"127.0.0.1:40000:ldap.internal:636".to_string()));
        assert_eq!(a.last().unwrap(), "ops@jump.example.org");

        let cfg = SshTunnelConfig { host: "h".into(), port: 22, user: " ".into(), identity_file: Some("".into()) };
        let a = ssh_args(&cfg, 1, "::1", 389, 0);
        assert!(!a.contains(&"-i".to_string()));
        assert!(a.contains(&"127.0.0.1:1:[::1]:389".to_string()));
        assert!(a.contains(&"ConnectTimeout=1".to_string()));
        assert_eq!(a.last().unwrap(), "h");
    }
}
