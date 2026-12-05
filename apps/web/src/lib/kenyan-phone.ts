export function parentPhoneAlias(e164Phone: string): string {
  return `${e164Phone.slice(1)}@phone.somaa.local`;
}
