use std::ffi::OsString;
use std::fs::{self, FileType, Metadata};
use std::io;
use std::os::unix::fs::{FileTypeExt, symlink};
use std::path::{Path, PathBuf};

const STAGING_DIR: &str = ".moving";

pub(super) struct Mover {
    staging: PathBuf,
}

impl Mover {
    pub(super) fn staging_in(data_dir: &Path) -> Mover {
        Mover { staging: data_dir.join(STAGING_DIR) }
    }

    pub(super) fn clear_stale_copies(&self) -> io::Result<()> {
        if metadata_if_present(&self.staging)?.is_none() {
            return Ok(());
        }
        eprintln!("removed the unfinished copies in {}", self.staging.display());
        remove_tree(&self.staging)
    }

    pub(super) fn move_entry(&self, source: &Path, target: &Path) -> io::Result<()> {
        let Some(source_metadata) = metadata_if_present(source)? else { return Ok(()) };
        let Some(target_metadata) = metadata_if_present(target)? else { return self.relocate(source, target) };
        if source_metadata.is_dir() && target_metadata.is_dir() {
            return self.merge_dirs(source, target);
        }
        eprintln!("kept {} and left {} where it is", target.display(), source.display());
        Ok(())
    }

    pub(super) fn move_to_free_target(&self, source: &Path, target: &Path) -> io::Result<()> {
        if metadata_if_present(target)?.is_some() {
            return Err(io::Error::new(io::ErrorKind::AlreadyExists, format!("{} already exists", target.display())));
        }
        self.relocate(source, target)
    }

    fn merge_dirs(&self, source: &Path, target: &Path) -> io::Result<()> {
        for name in entry_names(source)? {
            self.move_entry(&source.join(&name), &target.join(&name))?;
        }
        remove_if_empty(source);
        Ok(())
    }

    fn relocate(&self, source: &Path, target: &Path) -> io::Result<()> {
        match fs::rename(source, target) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::CrossesDevices => self.copy_then_remove(source, target)?,
            Err(error) => return Err(error),
        }
        eprintln!("moved {} to {}", source.display(), target.display());
        Ok(())
    }

    fn copy_then_remove(&self, source: &Path, target: &Path) -> io::Result<()> {
        if !is_copyable(fs::symlink_metadata(source)?.file_type()) {
            report_skipped(source);
            return Ok(());
        }
        fs::create_dir_all(&self.staging)?;
        let staged = self.staging.join(uuid::Uuid::new_v4().to_string());
        copy_tree(source, &staged)?;
        fs::rename(&staged, target)?;
        remove_if_empty(&self.staging);
        remove_tree(source)
    }
}

pub(super) fn entry_names(folder: &Path) -> io::Result<Vec<OsString>> {
    fs::read_dir(folder)?.map(|entry| entry.map(|entry| entry.file_name())).collect()
}

pub(super) fn metadata_if_present(path: &Path) -> io::Result<Option<Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

pub(super) fn remove_if_empty(folder: &Path) {
    let _ = fs::remove_dir(folder);
}

pub(super) fn remove_file_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

fn is_copyable(file_type: FileType) -> bool {
    file_type.is_file() || file_type.is_dir() || file_type.is_symlink()
}

fn report_skipped(path: &Path) {
    let kind = fs::symlink_metadata(path).map(|metadata| special_file_kind(metadata.file_type())).unwrap_or("entry");
    eprintln!("skipped the {kind} {}: only files, folders and links are copied", path.display());
}

fn special_file_kind(file_type: FileType) -> &'static str {
    if file_type.is_fifo() {
        return "pipe";
    }
    if file_type.is_socket() {
        return "socket";
    }
    "device"
}

fn copy_tree(source: &Path, target: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(source)?;
    let file_type = metadata.file_type();
    if file_type.is_symlink() {
        return symlink(fs::read_link(source)?, target);
    }
    if file_type.is_file() {
        return fs::copy(source, target).map(drop);
    }
    if !file_type.is_dir() {
        report_skipped(source);
        return Ok(());
    }
    fs::create_dir(target)?;
    for name in entry_names(source)? {
        copy_tree(&source.join(&name), &target.join(&name))?;
    }
    fs::set_permissions(target, metadata.permissions())
}

fn remove_tree(path: &Path) -> io::Result<()> {
    if fs::symlink_metadata(path)?.is_dir() {
        return fs::remove_dir_all(path);
    }
    fs::remove_file(path)
}

#[cfg(test)]
mod tests {
    use std::process::Command;

    use super::*;
    use crate::git::testing::write;

    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Scratch {
            let root = std::env::temp_dir().join(format!("exarch-moves-{name}-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(root.join("data")).unwrap();
            Scratch(root)
        }

        fn mover(&self) -> Mover {
            Mover::staging_in(&self.0.join("data"))
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn make_pipe(path: &Path) {
        assert!(Command::new("mkfifo").arg(path).status().unwrap().success());
    }

    #[test]
    fn copies_across_devices_through_the_staging_folder() {
        let scratch = Scratch::new("copy");
        let source = scratch.0.join("old/worktrees");
        write(&source, "harbor/a.txt", "work");
        symlink("a.txt", source.join("harbor/link")).unwrap();
        let target = scratch.0.join("data/worktrees");
        scratch.mover().copy_then_remove(&source, &target).unwrap();
        assert_eq!(fs::read_to_string(target.join("harbor/link")).unwrap(), "work");
        assert!(fs::symlink_metadata(target.join("harbor/link")).unwrap().is_symlink());
        assert!(!source.exists());
        assert!(!scratch.0.join("data").join(STAGING_DIR).exists());
    }

    #[test]
    fn skips_pipes_instead_of_reading_them() {
        let scratch = Scratch::new("special");
        let source = scratch.0.join("old/worktrees");
        write(&source, "harbor/a.txt", "work");
        make_pipe(&source.join("harbor/pipe"));
        let target = scratch.0.join("data/worktrees");
        scratch.mover().copy_then_remove(&source, &target).unwrap();
        assert_eq!(fs::read_to_string(target.join("harbor/a.txt")).unwrap(), "work");
        assert!(!target.join("harbor/pipe").exists());
    }

    #[test]
    fn leaves_a_lone_pipe_where_it_is() {
        let scratch = Scratch::new("lone-pipe");
        fs::create_dir_all(scratch.0.join("old")).unwrap();
        let source = scratch.0.join("old/pipe");
        make_pipe(&source);
        scratch.mover().copy_then_remove(&source, &scratch.0.join("data/pipe")).unwrap();
        assert!(fs::symlink_metadata(&source).unwrap().file_type().is_fifo());
        assert!(!scratch.0.join("data/pipe").exists());
    }

    #[test]
    fn clears_unfinished_copies() {
        let scratch = Scratch::new("stale");
        write(&scratch.0.join("data").join(STAGING_DIR), "half-copied/a.txt", "partial");
        scratch.mover().clear_stale_copies().unwrap();
        assert!(!scratch.0.join("data").join(STAGING_DIR).exists());
        scratch.mover().clear_stale_copies().unwrap();
    }

    #[test]
    fn refuses_to_replace_an_existing_target() {
        let scratch = Scratch::new("free");
        write(&scratch.0, "old/db", "old");
        write(&scratch.0, "data/db", "new");
        let error = scratch.mover().move_to_free_target(&scratch.0.join("old/db"), &scratch.0.join("data/db"));
        assert_eq!(error.unwrap_err().kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(scratch.0.join("old/db")).unwrap(), "old");
        assert_eq!(fs::read_to_string(scratch.0.join("data/db")).unwrap(), "new");
    }
}
