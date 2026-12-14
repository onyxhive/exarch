use std::fs::DirEntry;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::hive::Hive;

const MAX_LISTED_FOLDERS: usize = 500;
const HIDDEN_PREFIX: char = '.';

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FolderListing {
    pub path: String,
    pub parent: Option<String>,
    pub folders: Vec<Folder>,
}

pub fn existing_folder(path: &Path) -> AppResult<PathBuf> {
    if !path.is_absolute() {
        return Err(AppError::Invalid("the folder path must be absolute".into()));
    }
    let resolved =
        std::fs::canonicalize(path).map_err(|_| AppError::Invalid(format!("{} does not exist", path.display())))?;
    if !resolved.is_dir() {
        return Err(AppError::Invalid(format!("{} is not a folder", path.display())));
    }
    Ok(resolved)
}

fn home_folder() -> AppResult<PathBuf> {
    dirs::home_dir().ok_or(AppError::NotFound("home directory"))
}

fn path_text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn visible_folder(entry: DirEntry) -> Option<Folder> {
    let name = entry.file_name().into_string().ok()?;
    let path = entry.path();
    if name.starts_with(HIDDEN_PREFIX) || !path.is_dir() {
        return None;
    }
    Some(Folder { name, path: path_text(&path) })
}

fn child_folders(folder: &Path) -> AppResult<Vec<Folder>> {
    let mut folders: Vec<Folder> =
        std::fs::read_dir(folder)?.filter_map(Result::ok).filter_map(visible_folder).collect();
    folders.sort_by_cached_key(|folder| (folder.name.to_lowercase(), folder.name.clone()));
    folders.truncate(MAX_LISTED_FOLDERS);
    Ok(folders)
}

fn folder_listing(folder: &Path) -> AppResult<FolderListing> {
    let folder = existing_folder(folder)?;
    Ok(FolderListing {
        path: path_text(&folder),
        parent: folder.parent().map(path_text),
        folders: child_folders(&folder)?,
    })
}

impl Hive {
    pub fn list_folders(&self, path: Option<&str>) -> AppResult<FolderListing> {
        match path {
            Some(path) => folder_listing(Path::new(path)),
            None => folder_listing(&home_folder()?),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_folder() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("onyx-hive-folders-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::canonicalize(folder).unwrap()
    }

    #[test]
    fn lists_only_visible_child_folders_sorted_by_name() {
        let root = scratch_folder();
        for name in ["zeta", "Alpha", "beta", ".git", ".cache"] {
            std::fs::create_dir(root.join(name)).unwrap();
        }
        std::fs::write(root.join("notes.txt"), "hi").unwrap();
        let listing = folder_listing(&root).unwrap();
        let names: Vec<&str> = listing.folders.iter().map(|folder| folder.name.as_str()).collect();
        assert_eq!(names, ["Alpha", "beta", "zeta"]);
        assert_eq!(listing.path, path_text(&root));
        assert_eq!(listing.parent, root.parent().map(path_text));
        assert_eq!(listing.folders[0].path, path_text(&root.join("Alpha")));
    }

    #[test]
    fn caps_the_number_of_listed_folders() {
        let root = scratch_folder();
        for index in 0..MAX_LISTED_FOLDERS + 3 {
            std::fs::create_dir(root.join(format!("folder-{index:04}"))).unwrap();
        }
        let listing = folder_listing(&root).unwrap();
        assert_eq!(listing.folders.len(), MAX_LISTED_FOLDERS);
        assert_eq!(listing.folders[0].name, "folder-0000");
    }

    #[test]
    fn canonicalizes_the_listed_path() {
        let root = scratch_folder();
        std::fs::create_dir(root.join("inner")).unwrap();
        let listing = folder_listing(&root.join("inner").join("..")).unwrap();
        assert_eq!(listing.path, path_text(&root));
    }

    #[test]
    fn refuses_relative_missing_or_file_paths() {
        let root = scratch_folder();
        let file = root.join("notes.txt");
        std::fs::write(&file, "hi").unwrap();
        assert!(folder_listing(Path::new("relative/path")).is_err());
        assert!(folder_listing(&root.join("missing")).is_err());
        assert!(folder_listing(&file).is_err());
    }
}
