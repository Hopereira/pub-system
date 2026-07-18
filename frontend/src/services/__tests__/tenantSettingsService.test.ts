import api from '../api';
import { updateSlug } from '../tenantSettingsService';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    patch: jest.fn(),
  },
}));

describe('tenantSettingsService.updateSlug', () => {
  beforeEach(() => jest.clearAllMocks());

  it('preserva PATCH /empresa/slug, o payload e o contrato de resposta', async () => {
    const response = {
      slug: 'slug-novo',
      publicUrl: 'https://slug-novo.pubsystem.com.br',
    };
    (api.patch as jest.Mock).mockResolvedValue({ data: response });

    await expect(updateSlug('slug-novo')).resolves.toEqual(response);

    expect(api.patch).toHaveBeenCalledWith('/empresa/slug', { slug: 'slug-novo' });
    expect(api.patch).toHaveBeenCalledTimes(1);
  });
});
