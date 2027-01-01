import json
import os
import unittest
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
from backend.main import create_app
from backend.models import Paper
from backend.store import PostgresStore

CATALOG = json.loads((Path(__file__).resolve().parents[2] / 'dist/data/papers.json').read_text())
SAMPLE = CATALOG['papers'][0]

class MemoryStore:
    def __init__(self):
        self.data = {}
    def initialize(self): pass
    def ping(self): pass
    def list(self, workspace):
        return list(self.data.get(workspace, {}).values())
    def save(self, workspace, paper):
        self.data.setdefault(workspace, {})[paper.id] = paper
        return paper
    def delete(self, workspace, paper_id):
        return self.data.get(workspace, {}).pop(paper_id, None) is not None

class APIContract(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(create_app(MemoryStore()))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)
        self.headers = {'X-Workspace-ID': str(uuid4())}

    def test_catalog_and_index(self):
        papers = self.client.get('/api/catalog/papers.json')
        index = self.client.get('/api/catalog/index.json')
        self.assertEqual(papers.status_code, 200)
        self.assertEqual(len(papers.json()['papers']), 838)
        self.assertEqual(index.json()['paperIds'], [p['id'] for p in papers.json()['papers']])
        self.assertEqual(self.client.get('/api/catalog/unlisted.json').status_code, 404)

    def test_all_snapshot_metadata_valid(self):
        for record in CATALOG['papers']:
            self.assertEqual(Paper.model_validate(record).id, record['id'])

    def test_save_update_delete(self):
        for _ in range(2):
            self.assertEqual(self.client.put('/api/reading-list', json=SAMPLE, headers=self.headers).status_code, 200)
        resp = self.client.get('/api/reading-list', headers=self.headers)
        self.assertEqual(len(resp.json()), 1)
        self.assertEqual(resp.headers['cache-control'], 'no-store')
        self.assertEqual(self.client.delete('/api/reading-list', params={'paper_id': SAMPLE['id']}, headers=self.headers).status_code, 204)
        self.assertEqual(self.client.get('/api/reading-list', headers=self.headers).json(), [])

    def test_invalid_metadata(self):
        for changes in ({'title': ''}, {'url': 'javascript:alert(1)'}, {'year': 999}, {'citations': -1}, {'id': 'invalid'}, {'unexpected': True}):
            with self.subTest(changes=changes):
                self.assertEqual(self.client.put('/api/reading-list', headers=self.headers, json={**SAMPLE, **changes}).status_code, 422)

    def test_workspace_validation(self):
        self.assertEqual(self.client.get('/api/reading-list').status_code, 422)
        self.assertEqual(self.client.get('/api/reading-list', headers={'X-Workspace-ID': 'bad'}).status_code, 422)

    def test_openapi_contract_and_health(self):
        self.assertIn('/api/reading-list', self.client.get('/openapi.json').json()['paths'])
        self.assertEqual(self.client.get('/api/health').json()['database'], 'reachable')

@unittest.skipUnless(os.getenv('TEST_DATABASE_URL'), 'TEST_DATABASE_URL not set')
class PostgreSQLIntegration(unittest.TestCase):
    def test_persistence_isolation_idempotence_and_delete(self):
        dsn = os.environ['TEST_DATABASE_URL']
        a, b = {'X-Workspace-ID': str(uuid4())}, {'X-Workspace-ID': str(uuid4())}
        crossref = {**SAMPLE, 'id': 'crossref:10.1000/example/test', 'source': 'Crossref'}
        with TestClient(create_app(PostgresStore(dsn))) as client:
            self.assertEqual(client.get('/api/health').status_code, 200)
            self.assertEqual(client.put('/api/reading-list', headers=a, json=SAMPLE).status_code, 200)
            self.assertEqual(client.put('/api/reading-list', headers=a, json={**SAMPLE, 'title': 'Updated title'}).status_code, 200)
            self.assertEqual(client.put('/api/reading-list', headers=a, json=crossref).status_code, 200)
            self.assertEqual(client.get('/api/reading-list', headers=b).json(), [])
        # Independently constructed application and new connections must see persisted rows.
        with TestClient(create_app(PostgresStore(dsn))) as client:
            try:
                stored = {p['id']: p for p in client.get('/api/reading-list', headers=a).json()}
                self.assertEqual(len(stored), 2)
                self.assertEqual(stored[SAMPLE['id']]['title'], 'Updated title')
                self.assertEqual(client.delete('/api/reading-list', headers=b, params={'paper_id': SAMPLE['id']}).status_code, 204)
                self.assertEqual(len(client.get('/api/reading-list', headers=a).json()), 2)
            finally:
                for record in (SAMPLE, crossref):
                    self.assertEqual(client.delete('/api/reading-list', headers=a, params={'paper_id': record['id']}).status_code, 204)
            self.assertEqual(client.get('/api/reading-list', headers=a).json(), [])

if __name__ == '__main__':
    unittest.main()
