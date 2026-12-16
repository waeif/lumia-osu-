/**
 * Kullanıcıya gösterilmesi amaçlanan hata.
 * Merkezi işleyici bu hatanın metnini olduğu gibi gösterir; diğer tüm hatalar
 * yalnızca günlüğe yazılır ve kullanıcı genel bir mesaj görür.
 */
export class UserError extends Error {
  /**
   * @param {string} what Ne oldu (ör. "Bu turnuva bulunamadı.")
   * @param {string} next Kullanıcı ne yapmalı (ör. "Turnuva adını listeden seç.")
   */
  constructor(what, next) {
    super(what);
    this.name = 'UserError';
    this.what = what;
    this.next = next;
  }
}
