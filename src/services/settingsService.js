/**
 * Sunucu ayarları (/ayarlar). Discord'dan bağımsızdır: rol yalnızca gerekli alanlarıyla
 * ({ id, managed }) verilir, böylece testlerde Discord nesnesi gerekmez.
 * Yetki kontrolü (yalnızca "Sunucuyu Yönet") komut katmanında `lib/permissions.js` ile yapılır.
 */
import { UserError } from '../lib/errors.js';

/**
 * @typedef {object} RoleInput
 * @property {string} id
 * @property {boolean} managed Bot/entegrasyon rolü mü (Discord bu rolleri üyelere elle vermeye izin vermez)
 */

/**
 * Organizatör rolü olarak kullanılabilir mi? Kurallar:
 * - @everyone olamaz (kimliği sunucu kimliğiyle aynıdır) — herkes organizatör olurdu.
 * - Bot/entegrasyon rolü olamaz — üyelere verilemez, ayar işe yaramaz.
 * @param {RoleInput} role
 * @param {string} guildId
 * @throws {UserError}
 */
export function validateOrganizerRole(role, guildId) {
  if (role.id === guildId) {
    throw new UserError(
      '`@everyone` organizatör rolü olamaz; sunucudaki herkes turnuva yönetebilirdi.',
      'Organizatörler için ayrı bir rol oluştur ve `rol` seçeneğinde onu seç.',
    );
  }
  if (role.managed) {
    throw new UserError(
      'Bot veya entegrasyon rolleri organizatör rolü olamaz; bu roller üyelere verilemez.',
      'Üyelere verebildiğin normal bir rol seç.',
    );
  }
}

/**
 * @param {{ repos: import('../db/index.js').Repositories }} deps
 */
export function createSettingsService({ repos }) {
  return {
    /**
     * Rolü doğrular, kaydeder ve denetim kaydı yazar.
     * @param {{ guildId: string, actorId: string, role: RoleInput }} input
     * @returns {{ roleId: string, previousRoleId: string | null }}
     * @throws {UserError} Rol geçersizse
     */
    setOrganizerRole({ guildId, actorId, role }) {
      validateOrganizerRole(role, guildId);
      const { previousRoleId } = repos.transactions.setOrganizerRole({
        guildId,
        roleId: role.id,
        actorId,
      });
      return { roleId: role.id, previousRoleId };
    },
  };
}
