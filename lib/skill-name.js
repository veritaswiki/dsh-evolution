/** 技能名是单段目录名：拒绝空值、`.`/`..`、路径分隔符与 NUL，防止跨目录写入。 */
export function isSafeSkillName(name) {
  const value = String(name ?? "");
  return (
    value.length > 0 &&
    value !== "." &&
    value !== ".." &&
    !value.includes("/") &&
    !value.includes("\\") &&
    !value.includes("\0")
  );
}
